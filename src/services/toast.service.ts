import { Injectable, NgZone } from '@angular/core';

import { t } from '../i18n/t';

export type ToastKind = 'info' | 'success' | 'warning' | 'error' | 'danger';

/** 同类同文案共享一条提示，保留原位置，只延长显示时间。 */
export interface Toast {
    kind: ToastKind;
    title?: string;
    message: string;
    timer?: ReturnType<typeof setTimeout>;
}

/** 从最近一次相同操作起保留四秒，给用户留出阅读时间。 */
const DISPLAY_MS = 4000;
const MAX_TOASTS = 4;

@Injectable({ providedIn: 'root' })
export class ToastService {
    readonly toasts: Toast[] = [];

    constructor(private zone: NgZone) {}

    notice(message: string): void {
        this.push('info', message);
    }

    success(message: string, title?: string): void {
        this.push('success', message, title);
    }

    warning(message: string, title?: string): void {
        this.push('warning', message, title);
    }

    error(message: string, title?: string): void {
        this.push('error', message, title);
    }

    danger(message: string, title?: string): void {
        this.push('danger', message, title);
    }

    /** 提前关闭或淘汰时一并清理计时器。 */
    remove(toast: Toast): void {
        clearTimeout(toast.timer);
        const index = this.toasts.indexOf(toast);
        if (index >= 0) this.toasts.splice(index, 1);
    }

    /** 按显示文本合并，保留接入提醒等操作传入的专用标题。 */
    private push(kind: ToastKind, message: string, title?: string): void {
        const text = t(message);
        const heading = title ? t(title) : undefined;
        // 工具栏和宿主异步回调可能在 Angular 外部触发，添加和到期都要刷新视图。
        this.zone.run(() => {
            const existing = this.toasts.find(
                row => row.kind === kind && row.message === text && row.title === heading,
            );
            const toast: Toast = existing ?? { kind, message: text, title: heading };
            if (!existing) {
                if (this.toasts.length >= MAX_TOASTS) this.remove(this.toasts[0]);
                this.toasts.push(toast);
            }
            clearTimeout(toast.timer);
            toast.timer = setTimeout(() => this.remove(toast), DISPLAY_MS);
        });
    }
}
