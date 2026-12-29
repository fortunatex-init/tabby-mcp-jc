import { Component, Input, ViewEncapsulation } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';

import { MCP_MODAL_STYLES, type McpModalAccent } from './modal-style';

@Component({
    encapsulation: ViewEncapsulation.None,
    styles: [MCP_MODAL_STYLES],
    template: `
        <div class="modal-header py-2">
            <h5 class="modal-title fs-6" [id]="titleId">
                <i
                    class="fas fa-fw mcp-modal-title-icon"
                    [ngClass]="
                        accent === 'primary' ? 'fa-question-circle' : 'fa-exclamation-triangle'
                    "
                    aria-hidden="true"
                ></i>
                {{ title | mcpT }}
            </h5>
        </div>
        <div class="modal-body">
            <div class="small" style="white-space: pre-wrap;">{{ message }}</div>
        </div>
        <div class="modal-footer">
            <button
                class="btn btn-ghost"
                (click)="modal.dismiss()"
                [attr.ngbAutofocus]="accent !== 'primary' ? '' : null"
            >
                {{ 'common.cancel' | mcpT }}
            </button>
            <button
                class="btn"
                [ngClass]="accent === 'primary' ? 'btn-primary' : 'btn-outline-' + accent"
                (click)="modal.close(true)"
                [attr.ngbAutofocus]="accent === 'primary' ? '' : null"
            >
                {{ confirmText | mcpT }}
            </button>
        </div>
    `,
})
export class SimpleConfirmComponent {
    titleId = 'mcp-simple-confirm-title';
    @Input() title = 'common.confirm';
    @Input() message = '';
    @Input() confirmText = 'common.ok';
    /** 警告和危险操作均默认聚焦取消，避免回车误授权。 */
    @Input() accent: McpModalAccent = 'primary';

    constructor(public modal: NgbActiveModal) {}
}
