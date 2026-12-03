import { Injectable } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { mcpModalOptions } from '../components/modal-style';
import { SimpleConfirmComponent } from '../components/simpleConfirm.component';

@Injectable({ providedIn: 'root' })
export class ConfirmService {
    /** 同页连续或并发打开的确认框分别关联自己的标题。 */
    private nextTitleId = 0;
    constructor(private ngbModal: NgbModal) {}

    async ask(
        title: string,
        message: string,
        confirmText: string,
        danger = false,
    ): Promise<boolean> {
        const titleId = 'mcp-simple-confirm-title-' + ++this.nextTitleId;
        const modal = this.ngbModal.open(
            SimpleConfirmComponent,
            mcpModalOptions(danger ? 'danger' : 'primary', titleId),
        );
        const inst = modal.componentInstance as SimpleConfirmComponent;
        inst.titleId = titleId;
        inst.title = title;
        inst.message = message;
        inst.confirmText = confirmText;
        inst.danger = danger;
        try {
            return (await modal.result) === true;
        } catch {
            return false;
        }
    }
}
