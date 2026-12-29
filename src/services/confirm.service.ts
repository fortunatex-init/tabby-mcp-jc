import { Injectable, NgZone } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { type McpModalAccent, mcpModalOptions } from '../components/modal-style';
import { SimpleConfirmComponent } from '../components/simpleConfirm.component';

@Injectable({ providedIn: 'root' })
export class ConfirmService {
    /** 同页连续或并发打开的确认框分别关联自己的标题。 */
    private nextTitleId = 0;
    constructor(
        private ngbModal: NgbModal,
        private zone: NgZone,
    ) {}

    /** 同一个级别控制外框、图标、按钮和默认焦点，避免警告与破坏性操作混用。 */
    async ask(
        title: string,
        message: string,
        confirmText: string,
        accent: McpModalAccent = 'primary',
    ): Promise<boolean> {
        const titleId = 'mcp-simple-confirm-title-' + ++this.nextTitleId;
        // 宿主异步回调可能在 Angular 外部。首次聚焦前必须完成按钮和警告级别绑定。
        const modal = this.zone.run(() => {
            const ref = this.ngbModal.open(
                SimpleConfirmComponent,
                mcpModalOptions(accent, titleId),
            );
            const inst = ref.componentInstance as SimpleConfirmComponent;
            Object.assign(inst, { titleId, title, message, confirmText, accent });
            return ref;
        });
        try {
            return (await modal.result) === true;
        } catch {
            return false;
        }
    }
}
