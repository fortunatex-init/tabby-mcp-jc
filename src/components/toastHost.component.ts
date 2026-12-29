import { CommonModule } from '@angular/common';
import { Component, ViewEncapsulation } from '@angular/core';

import { ToastService } from '../services/toast.service';
import { MCP_UI_STYLES } from './shared-ui-styles';

@Component({
    standalone: true,
    selector: 'mcp-toast-host',
    imports: [CommonModule],
    encapsulation: ViewEncapsulation.None,
    styles: [MCP_UI_STYLES],
    template: `
        <div class="mcp-toast-stack" role="status" aria-live="polite" aria-relevant="additions">
            <div
                *ngFor="let t of toast.toasts"
                class="mcp-message"
                [ngClass]="'mcp-toast-' + t.kind"
            >
                <svg viewBox="0 0 20 20" aria-hidden="true">
                    <circle cx="10" cy="10" r="9" fill="currentColor" />
                    <g
                        [ngSwitch]="t.kind"
                        stroke="var(--bs-body-bg)"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        fill="none"
                    >
                        <path *ngSwitchCase="'success'" d="m6 10 2.7 2.7L14 7.5" />
                        <path *ngSwitchCase="'info'" d="M10 6h.01M10 9v5" />
                        <path *ngSwitchCase="'warning'" d="M10 6v5m0 3h.01" />
                        <path *ngSwitchDefault d="m7 7 6 6m0-6-6 6" />
                    </g>
                </svg>
                <span>
                    <strong *ngIf="t.title">{{ t.title }}</strong
                    >{{ t.message }}
                </span>
            </div>
        </div>
    `,
})
export class ToastHostComponent {
    constructor(public toast: ToastService) {}
}
