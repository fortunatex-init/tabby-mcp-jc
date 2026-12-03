import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';

import { ActivityEntry, ActivityKind, pushActivity } from '../core/activity';
import {
    clearPauseOnStartup,
    setPaused,
    syncPauseState,
    watchPauseState,
} from '../core/pause-flag';

@Injectable({ providedIn: 'root' })
export class McpControlService implements OnDestroy {
    private nextActivityId = 1;
    private activities: ActivityEntry[] = [];
    private unwatchPause?: () => void;

    readonly paused$ = new BehaviorSubject<boolean>(false);
    readonly activities$ = new BehaviorSubject<ActivityEntry[]>([]);
    readonly cancelWaits$ = new Subject<void>();

    initOnStartup(): void {
        if (this.unwatchPause) return;
        clearPauseOnStartup();
        this.unwatchPause = watchPauseState(({ paused }, revoked) => {
            if (paused !== this.paused$.value) this.paused$.next(paused);
            if (revoked) this.cancelWaits$.next();
        });
    }

    ngOnDestroy(): void {
        this.unwatchPause?.();
        this.unwatchPause = undefined;
    }

    get paused(): boolean {
        return syncPauseState().paused;
    }

    pauseAll(): void {
        setPaused(true);
        this.record('pause', '全部断开并暂停');
    }

    resume(): void {
        setPaused(false);
        this.record('resume', '已恢复服务');
    }

    record(kind: ActivityKind, summary: string, extra?: { tabId?: string; result?: string }): void {
        const r = pushActivity(
            this.activities,
            {
                at: Date.now(),
                kind,
                summary,
                tabId: extra?.tabId,
                result: extra?.result,
            },
            this.nextActivityId,
        );
        this.activities = r.list;
        this.nextActivityId = r.nextId;
        this.activities$.next(this.activities);
    }
}
