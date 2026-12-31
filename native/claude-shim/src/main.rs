//! Claude Desktop stdio 入口。所有工具定义、权限校验和分派仍由 Tabby 处理。
mod transport;

use hyper::{body::Bytes, StatusCode};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    env, fs,
    io::{self, BufRead, Read, Write},
    path::PathBuf,
    thread,
    time::Duration,
};
use tokio::{
    sync::{mpsc, oneshot},
    task::{AbortHandle, JoinSet},
    time::timeout,
};
use transport::{Endpoint, Reply};

/// 与 Tabby HTTP 入口相同的单条消息字节上限。
const MAX_LINE: u64 = 4 * 1024 * 1024;

/// 在独立线程读取 stdin，丢弃超长行的全部余段，不会将其尾部当作新指令。
fn input() -> (mpsc::Receiver<Vec<u8>>, oneshot::Receiver<()>) {
    let (closed, eof) = oneshot::channel();
    let (tx, rx) = mpsc::channel(8);
    thread::spawn(move || {
        let mut reader = io::stdin().lock();
        let mut dropping = false;
        loop {
            let mut line = Vec::new();
            match reader
                .by_ref()
                .take(MAX_LINE + 1)
                .read_until(b'\n', &mut line)
            {
                Ok(0) | Err(_) => break,
                _ => {}
            }
            if line.last() != Some(&b'\n') && line.len() as u64 > MAX_LINE {
                dropping = true;
                continue;
            }
            if dropping {
                dropping = false;
                continue;
            }
            if line.last() == Some(&b'\n') {
                line.pop();
            }
            if tx.blocking_send(line).is_err() {
                break;
            }
        }
        // 握手期间为保序会暂停读取队列，EOF 仍要能打断正在等待的握手。
        let _ = closed.send(());
    });
    (rx, eof)
}

/// 单独写 stdout。即使客户端暂停读取大响应，主循环仍能处理取消和退出。
struct Output(mpsc::UnboundedSender<Bytes>);

impl Output {
    fn start() -> Self {
        let (tx, mut rx) = mpsc::unbounded_channel::<Bytes>();
        thread::spawn(move || {
            let mut out = io::stdout().lock();
            while let Some(data) = rx.blocking_recv() {
                if out.write_all(&data).is_err()
                    || out.write_all(b"\n").is_err()
                    || out.flush().is_err()
                {
                    break;
                }
            }
        });
        Self(tx)
    }

    /// 管道断开时接收端会关闭，主循环随即撤销仍在等待确认的操作。
    fn send(&self, data: Bytes) {
        let _ = self.0.send(data);
    }

    /// RPC 通知没有请求编号，连接错误也不能产生额外响应。
    fn fail(&self, id: Option<&Value>, code: i32, message: &str) {
        if let Some(id) = id {
            self.send(Bytes::from(
                json!({
                    "jsonrpc":"2.0", "id":id, "error":{"code":code,"message":message}
                })
                .to_string(),
            ));
        }
    }

    /// 在途请求可能已在窗口执行，报告失效并由客户端决定后续操作，绝不重放。
    fn expired(&self, id: Option<&Value>) {
        self.fail(id, -32002, "Tabby MCP by JC session expired. Reconnect.");
    }
}

/// 每个 HTTP 任务只返回一次结果，通知不登记请求编号。
struct Completion {
    id: Option<Value>,
    reply: Option<Reply>,
    init: bool,
}

/// 一个子进程独占一个 HTTP 会话。长时间等待确认的工具调用不能阻塞 ping 或取消。
struct Bridge {
    root: PathBuf,
    endpoint: Option<Endpoint>,
    session: Option<String>,
    initializing: bool,
    calls: JoinSet<Completion>,
    pending: HashMap<Value, AbortHandle>,
    out: Output,
}

impl Bridge {
    /// 主动暂停沿用静默取消语义。意外失效时，所有未被客户端取消的请求都必须收到错误。
    fn revoke(&mut self, paused: bool) {
        self.session = None;
        self.initializing = false;
        self.calls = JoinSet::new();
        for (id, _) in self.pending.drain() {
            if !paused {
                self.out.expired(Some(&id));
            }
        }
    }

    /// 收发前核对端口、Token 和暂停代次，区分主动暂停与端点切换。
    fn refresh(&mut self) -> bool {
        let paused = self.root.join("pause.flag").try_exists().unwrap_or(true);
        let endpoint = Endpoint::read(&self.root).ok();
        if paused || self.endpoint != endpoint {
            let pause_changed = self
                .endpoint
                .as_ref()
                .zip(endpoint.as_ref())
                .is_some_and(|(old, new)| old.pause_changed(new));
            self.revoke(paused || pause_changed);
            self.endpoint = endpoint;
        }
        paused
    }

    /// 响应任务已从 pending 移除，因此撤销其它调用时不会重复回复当前编号。
    fn respond(&mut self, completed: Completion) {
        let id = completed.id.as_ref();
        let Some(reply) = completed.reply else {
            return self.out.fail(
                id,
                -32000,
                "Cannot reach Tabby MCP by JC. Check Tabby and reconnect.",
            );
        };
        match reply.status {
            StatusCode::OK | StatusCode::BAD_REQUEST => {
                if completed.init && reply.status == StatusCode::OK {
                    self.session = reply.session;
                }
                if id.is_some() && !reply.body.is_empty() {
                    self.out.send(reply.body);
                }
            }
            StatusCode::ACCEPTED if id.is_none() => {}
            // 服务清理会话时，被中止的调用可能返回空 202。客户端主动取消的任务已被移除。
            StatusCode::NOT_FOUND | StatusCode::ACCEPTED => {
                self.revoke(false);
                self.out.expired(id);
            }
            StatusCode::SERVICE_UNAVAILABLE => {
                self.revoke(true);
                self.out.fail(id, -32000, "MCP paused by user");
            }
            _ => {
                self.revoke(false);
                self.out
                    .fail(id, -32000, "Tabby MCP by JC rejected the request. Reconnect.");
            }
        }
    }

    /// 仅解析路由所需字段，客户端信息、参数和工具定义原样通过 HTTP 交给插件。
    fn dispatch(&mut self, line: Vec<u8>) {
        let Ok(message) = serde_json::from_slice::<Value>(&line) else {
            return;
        };
        let method = message.get("method").and_then(Value::as_str);
        let id = message.get("id");
        let init = method == Some("initialize");
        let tool = method == Some("tools/call");
        if message["jsonrpc"] != "2.0"
            || method.is_none()
            || id.is_some_and(|v| !v.is_number() && !v.is_string())
            || (init && id.is_none())
        {
            return self
                .out
                .fail(Some(id.unwrap_or(&Value::Null)), -32600, "invalid request");
        }
        if method == Some("notifications/cancelled") {
            if let Some(handle) = self.pending.remove(&message["params"]["requestId"]) {
                // 关闭原请求的连接，Tabby 会把断开转换成对应管道请求的取消信号。
                handle.abort();
            }
            return;
        }
        if self.refresh() {
            return self.out.fail(id, -32000, "MCP paused by user");
        }
        let Some(endpoint) = self.endpoint.clone() else {
            return self
                .out
                .fail(id, -32000, "Open Tabby and enable MCP before connecting.");
        };
        if self.session.is_none() && !init && method != Some("ping") {
            return self
                .out
                .fail(id, -32002, "initialize a client session first");
        }
        if init && self.session.is_some() {
            return self.out.fail(id, -32600, "session already initialized");
        }
        if tool && id.is_none() {
            return;
        }
        if id.is_some_and(|key| self.pending.contains_key(key)) {
            return self.out.fail(id, -32600, "request id already in use");
        }

        // 只有首次握手需要保序。ping、列表和通知的网络等待都不能占用主循环。
        self.initializing = init;
        let sid = self.session.clone();
        let key = id.cloned();
        let handle = self.calls.spawn(async move {
            let send = endpoint.send(sid.as_deref(), Some(line));
            let reply = if tool {
                send.await.ok()
            } else {
                timeout(Duration::from_secs(5), send)
                    .await
                    .ok()
                    .and_then(Result::ok)
            };
            Completion {
                id: key,
                reply,
                init,
            }
        });
        if let Some(id) = id {
            self.pending.insert(id.clone(), handle);
        }
    }

    /// stdin 关闭时注销 HTTP 会话，释放仍在等待人工确认的调用。
    async fn run(&mut self) {
        let (mut lines, mut eof) = input();
        loop {
            tokio::select! {
                _ = self.out.0.closed() => break,
                _ = &mut eof, if self.initializing => break,
                line = lines.recv(), if !self.initializing => match line {
                    Some(line) => self.dispatch(line),
                    None => break,
                },
                result = self.calls.join_next_with_id(), if !self.calls.is_empty() => {
                    let Some(Ok((task, completed))) = result else { continue };
                    // 刷新前保留当前编号，端点切换时它也需要收到失效通知。
                    if self.refresh() {
                        continue;
                    }
                    if let Some(id) = &completed.id {
                        // 取消后客户端可复用编号，迟到的结果不能移除新任务。
                        if !self.pending.get(id).is_some_and(|h| h.id() == task) {
                            continue;
                        }
                        self.pending.remove(id);
                    }
                    if completed.init {
                        self.initializing = false;
                    }
                    self.respond(completed);
                }
            }
        }
        self.calls.abort_all();
        if let (Some(endpoint), Some(sid)) = (&self.endpoint, &self.session) {
            let _ = timeout(Duration::from_secs(1), endpoint.send(Some(sid), None)).await;
        }
    }
}

/// 插件把程序部署在状态目录的 bin 子目录，跨平台复用同一定位规则。
#[tokio::main(flavor = "current_thread")]
async fn main() -> io::Result<()> {
    let path = env::current_exe()?;
    let root = path
        .parent()
        .and_then(|p| p.parent())
        .ok_or(io::ErrorKind::NotFound)?;
    let mut bridge = Bridge {
        root: fs::canonicalize(root)?,
        endpoint: None,
        session: None,
        initializing: false,
        out: Output::start(),
        calls: JoinSet::new(),
        pending: HashMap::new(),
    };
    bridge.run().await;
    Ok(())
}
