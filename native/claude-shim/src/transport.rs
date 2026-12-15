//! 连接插件已公布的回环端口。必须先在同一 TCP 连接上核对目录和凭据，再发 Bearer。
use hmac::{Hmac, KeyInit, Mac};
use http_body_util::{BodyExt, Full};
use hyper::{body::Bytes, client::conn::http1, Method, Request, StatusCode};
use hyper_util::rt::TokioIo;
use sha2::Sha256;
use std::{error::Error, fs, io, net::Ipv4Addr, path::Path, time::Duration};
use tokio::{net::TcpStream, task::JoinHandle, time::timeout};

type Result<T> = std::result::Result<T, Box<dyn Error + Send + Sync>>;

/// 轮换凭据、切换端口或快速暂停再恢复后，不能沿用旧会话。
#[derive(Clone, PartialEq, Eq)]
pub struct Endpoint {
    port: u16,
    token: String,
    generation: String,
    directory: String,
}

/// 只保留 stdio 需要的 HTTP 会话标识、状态和响应正文。
pub struct Reply {
    pub status: StatusCode,
    pub session: Option<String>,
    pub body: Bytes,
}

/// 取消或退出时关闭对应连接，由 Tabby 中止等待确认的操作。
struct Driver(JoinHandle<Result<()>>);
impl Drop for Driver {
    fn drop(&mut self) {
        self.0.abort();
    }
}

impl Endpoint {
    /// 快速暂停再恢复也会更换代次，此时应丢弃旧调用，避免影响恢复后的同号请求。
    pub fn pause_changed(&self, next: &Self) -> bool {
        self.generation != next.generation
    }

    /// 仅从插件状态目录读取地址和凭据，不将 Token 放进命令行或 Claude 配置。
    pub fn read(root: &Path) -> Result<Self> {
        let port = fs::read_to_string(root.join("http-port"))?
            .trim()
            .parse::<u16>()?;
        let token = fs::read_to_string(root.join("token"))?.trim().to_owned();
        if port == 0 || token.is_empty() {
            return Err("Missing MCP endpoint".into());
        }
        let generation = match fs::read_to_string(root.join("pause.generation")) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => String::new(),
            other => other?,
        };
        let directory = root.to_str().ok_or("Invalid state directory")?.to_owned();
        #[cfg(windows)]
        let directory = match directory.strip_prefix(r"\\?\UNC\") {
            Some(unc) => format!(r"\\{unc}"),
            None => directory
                .strip_prefix(r"\\?\")
                .unwrap_or(&directory)
                .to_owned(),
        }
        .to_lowercase();
        Ok(Self {
            port,
            token,
            generation,
            directory,
        })
    }

    /// 对齐 src/core/http-probe.ts 的 HMAC，防止端口被其它进程接管时泄露凭据。
    async fn connect(&self) -> Result<(http1::SendRequest<Full<Bytes>>, Driver)> {
        let stream = TcpStream::connect((Ipv4Addr::LOCALHOST, self.port)).await?;
        let (mut client, connection) = http1::handshake(TokioIo::new(stream)).await?;
        let driver = Driver(tokio::spawn(async move {
            connection.await?;
            Ok(())
        }));
        let mut nonce = [0u8; 16];
        getrandom::fill(&mut nonce).map_err(|_| "Cannot create nonce")?;
        let challenge = format!("{:032x}", u128::from_be_bytes(nonce));
        let request = Request::head("/mcp")
            .header("Host", format!("127.0.0.1:{}", self.port))
            .header("x-tabby-mcp-challenge", &challenge)
            .body(Full::new(Bytes::new()))?;
        let response = client.send_request(request).await?;
        let mut proof = Hmac::<Sha256>::new_from_slice(self.token.as_bytes())?;
        proof.update(b"tabby-mcp-jc:http-probe\0");
        proof.update(self.directory.as_bytes());
        proof.update(b"\0");
        proof.update(challenge.as_bytes());
        let expected: String = proof
            .finalize()
            .into_bytes()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        if response.status() != StatusCode::UNAUTHORIZED
            || response
                .headers()
                .get("x-tabby-mcp-proof")
                .map(|v| v.as_bytes())
                != Some(expected.as_bytes())
        {
            return Err("MCP endpoint identity mismatch".into());
        }
        Ok((client, driver))
    }

    /// 不跟随跳转、不自动重放。交互确认可以长时间等待，仅给连接和身份探测设超时。
    pub async fn send(&self, session: Option<&str>, message: Option<Vec<u8>>) -> Result<Reply> {
        let (mut client, _driver) = timeout(Duration::from_secs(3), self.connect()).await??;
        let method = if message.is_some() {
            Method::POST
        } else {
            Method::DELETE
        };
        let mut builder = Request::builder()
            .method(method)
            .uri("/mcp")
            .header("Host", format!("127.0.0.1:{}", self.port))
            .header("Authorization", format!("Bearer {}", self.token))
            .header("Content-Type", "application/json")
            .header("Accept", "application/json, text/event-stream");
        if let Some(id) = session {
            builder = builder.header("Mcp-Session-Id", id);
        }
        let req = builder.body(Full::new(Bytes::from(message.unwrap_or_default())))?;
        let response = client.send_request(req).await?;
        let status = response.status();
        let session = response
            .headers()
            .get("mcp-session-id")
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned);
        let body = response.into_body().collect().await?.to_bytes();
        Ok(Reply {
            status,
            session,
            body,
        })
    }
}
