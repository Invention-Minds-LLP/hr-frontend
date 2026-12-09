import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CardModule } from 'primeng/card';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ButtonModule } from 'primeng/button';
import { TooltipModule } from 'primeng/tooltip';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { Dashboard } from '../../services/dashboard/dashboard';
import { OvertimeService } from '../../services/overtime/overtime';
import { ModuleGuide } from '../../shared/module-guide/module-guide';

/**
 * The approver's screen. Raising a request lives on My Profile, where every
 * employee already goes — putting a second form here would be two doors into
 * the same act.
 */
@Component({
  selector: 'app-ot-approvals',
  imports: [
    CommonModule,
    FormsModule,
    CardModule,
    TableModule,
    TagModule,
    ButtonModule,
    TooltipModule,
    DialogModule,
    TextareaModule,
    ToastModule,
    ModuleGuide,
  ],
  providers: [MessageService],
  templateUrl: './ot-approvals.html',
  styleUrl: './ot-approvals.css',
})
export class OtApprovals implements OnInit {
  /** Biometric- and HR-sourced OT: the legacy manager → HR queue. */
  records: any[] = [];

  // Employee-raised requests, split by the question they ask: may these hours
  // be worked, and did the work actually happen.
  awaitingApproval: any[] = [];
  awaitingAck: any[] = [];
  /** HR's final sign-off queue. Empty for anyone without the permission. */
  awaitingHr: any[] = [];

  loading = true;
  actionLoading: { [id: number]: boolean } = {};

  isHRManager = Number(localStorage.getItem('roleId')) === 1;

  // Rejection carries a reason; the API refuses one without.
  rejectDialogVisible = false;
  rejectTarget: any = null;
  rejectReason = '';

  // Acknowledgement sets the payable minutes, so it gets its own dialog rather
  // than a bare button — "done" and "how long did it actually take" are one act.
  ackDialogVisible = false;
  ackTarget: any = null;
  ackCompleted = true;
  ackHours: number | null = null;
  ackNote = '';

  constructor(
    private api: Dashboard,
    private overtime: OvertimeService,
    private messageService: MessageService,
  ) {}

  ngOnInit() {
    this.load();
  }

  load() {
    this.loading = true;
    // Every action sets actionLoading[id] before firing and refreshes on
    // success; without clearing it here the row's buttons stay disabled until
    // the page is reloaded, even though the work finished.
    this.actionLoading = {};

    // The legacy queues are permission-gated; the request queue is open to any
    // signed-in user and decides server-side who may act, so a non-manager gets
    // an empty list rather than an error. Each call falls back to an empty
    // result instead of failing the whole page.
    forkJoin({
      legacy: (this.isHRManager
        ? forkJoin({
            hr: this.api.getHROtPending().pipe(catchError(() => of([]))),
            manager: this.api.getManagerOtPending().pipe(catchError(() => of([]))),
          })
        : forkJoin({
            hr: of([] as any[]),
            manager: this.api.getManagerOtPending().pipe(catchError(() => of([]))),
          })),
      pending: this.overtime.getPending().pipe(
        catchError(() => of({ awaitingApproval: [], awaitingAcknowledgement: [], counts: { awaitingApproval: 0, awaitingAcknowledgement: 0 } })),
      ),
      // 403 for anyone without admin.otApprovals.view — an empty queue, not an
      // error, so a plain reporting manager still gets their own sections.
      hrPending: this.overtime.getHrPending().pipe(catchError(() => of([] as any[]))),
    }).subscribe({
      next: ({ legacy, pending, hrPending }) => {
        const hrItems = (legacy.hr || []).map((r: any) => ({ ...r, _source: 'HR' }));
        const managerItems = (legacy.manager || []).map((r: any) => ({ ...r, _source: 'MANAGER' }));
        this.records = [...managerItems, ...hrItems];

        this.awaitingApproval = pending?.awaitingApproval || [];
        this.awaitingAck = pending?.awaitingAcknowledgement || [];
        this.awaitingHr = hrPending || [];
        this.loading = false;
      },
      error: () => { this.loading = false; },
    });
  }

  // ── Legacy queue actions ──────────────────────────────────────────────────

  approve(row: any) {
    this.actionLoading[row.id] = true;
    const call = row._source === 'HR'
      ? this.api.approveOrRejectOT([row.id], 'APPROVE')
      : this.api.approveOrRejectOTManager([row.id], 'APPROVE');

    call.subscribe({
      next: () => {
        this.messageService.add({ severity: 'success', summary: 'Approved', detail: row._source === 'HR' ? 'OT approved by HR' : 'OT approved and sent to HR' });
        this.load();
      },
      error: () => { this.actionLoading[row.id] = false; }
    });
  }

  reject(row: any) {
    this.actionLoading[row.id] = true;
    const call = row._source === 'HR'
      ? this.api.approveOrRejectOT([row.id], 'REJECT')
      : this.api.approveOrRejectOTManager([row.id], 'REJECT');

    call.subscribe({
      next: () => {
        this.messageService.add({ severity: 'info', summary: 'Rejected', detail: 'OT rejected' });
        this.load();
      },
      error: () => { this.actionLoading[row.id] = false; }
    });
  }

  // ── Deciding a request ────────────────────────────────────────────────────

  approveRequest(row: any) {
    this.actionLoading[row.id] = true;
    this.overtime.decide(row.id, true).subscribe({
      next: () => {
        this.messageService.add({ severity: 'success', summary: 'Approved', detail: 'Hours sanctioned — confirm the work once the day has passed' });
        this.load();
      },
      error: (e) => {
        this.actionLoading[row.id] = false;
        this.messageService.add({ severity: 'error', summary: 'Error', detail: e.error?.message || 'Failed' });
      },
    });
  }

  /** Which stage the reject dialog is acting on. */
  rejectStage: 'MANAGER' | 'HR' = 'MANAGER';

  openReject(row: any, stage: 'MANAGER' | 'HR' = 'MANAGER') {
    this.rejectTarget = row;
    this.rejectStage = stage;
    this.rejectReason = '';
    this.rejectDialogVisible = true;
  }

  confirmReject() {
    if (!this.rejectReason.trim()) {
      this.messageService.add({ severity: 'warn', summary: 'Reason required', detail: 'Say why you are rejecting it' });
      return;
    }
    const row = this.rejectTarget;
    const reason = this.rejectReason.trim();
    this.actionLoading[row.id] = true;

    const call = this.rejectStage === 'HR'
      ? this.overtime.hrDecide(row.id, false, reason)
      : this.overtime.decide(row.id, false, reason);

    call.subscribe({
      next: () => {
        this.messageService.add({ severity: 'info', summary: 'Rejected' });
        this.rejectDialogVisible = false;
        this.load();
      },
      error: (e) => {
        this.actionLoading[row.id] = false;
        this.messageService.add({ severity: 'error', summary: 'Error', detail: e.error?.message || 'Failed' });
      },
    });
  }

  // ── HR sign-off ───────────────────────────────────────────────────────────

  hrApprove(row: any) {
    this.actionLoading[row.id] = true;
    this.overtime.hrDecide(row.id, true).subscribe({
      next: () => {
        this.messageService.add({
          severity: 'success', summary: 'Approved',
          detail: `${this.formatDuration(row.minutes)} will be paid`,
        });
        this.load();
      },
      error: (e) => {
        this.actionLoading[row.id] = false;
        this.messageService.add({ severity: 'error', summary: 'Error', detail: e.error?.message || 'Failed' });
      },
    });
  }

  // ── Acknowledging the work ────────────────────────────────────────────────

  /**
   * Minutes between the scheduled shift end and the actual check-out, when the
   * biometric sync has filled both in. This is what the clock says the person
   * worked; it is deliberately NOT written to `minutes` on an employee-raised
   * row, so the manager is the one who decides what becomes payable.
   */
  punchMinutes(row: any): number | null {
    if (!row?.scheduledEnd || !row?.checkOut) return null;
    const mins = Math.round((new Date(row.checkOut).getTime() - new Date(row.scheduledEnd).getTime()) / 60000);
    return mins > 0 ? mins : null;
  }

  openAck(row: any) {
    this.ackTarget = row;
    this.ackCompleted = true;
    // Default to what the punch says, falling back to the sanctioned figure
    // when there is no check-out to go on.
    const actual = this.punchMinutes(row) ?? row.expectedMinutes ?? null;
    this.ackHours = actual ? +(actual / 60).toFixed(2) : null;
    this.ackNote = '';
    this.ackDialogVisible = true;
  }

  confirmAck() {
    const row = this.ackTarget;
    if (!this.ackCompleted && !this.ackNote.trim()) {
      this.messageService.add({ severity: 'warn', summary: 'Note required', detail: 'Explain why it was not completed — this removes the overtime from payroll' });
      return;
    }
    const hours = Number(this.ackHours);
    const actualMinutes = this.ackCompleted && Number.isFinite(hours) && hours >= 0
      ? Math.round(hours * 60)
      : undefined;

    this.actionLoading[row.id] = true;
    this.overtime.acknowledge(row.id, this.ackCompleted, actualMinutes, this.ackNote.trim() || undefined).subscribe({
      next: () => {
        this.messageService.add({
          severity: this.ackCompleted ? 'success' : 'info',
          summary: this.ackCompleted ? 'Confirmed' : 'Marked not completed',
          detail: this.ackCompleted
            ? 'Sent to HR for final approval'
            : 'Overtime will not be paid',
        });
        this.ackDialogVisible = false;
        this.load();
      },
      error: (e) => {
        this.actionLoading[row.id] = false;
        this.messageService.add({ severity: 'error', summary: 'Error', detail: e.error?.message || 'Failed' });
      },
    });
  }

  // ── Display helpers ───────────────────────────────────────────────────────

  employeeName(row: any): string {
    if (row.employeeName) return row.employeeName;
    const e = row.employee;
    return e ? `${e.firstName} ${e.lastName}` : '—';
  }

  employeeCode(row: any): string {
    return row.employeeCode || row.employee?.employeeCode || '—';
  }

  formatTime(d: string | Date | null): string {
    if (!d) return '—';
    return new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
  }

  formatDate(d: string | Date | null): string {
    if (!d) return '—';
    const dt = new Date(d);
    const dd = String(dt.getDate()).padStart(2, '0');
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    return `${dd}-${mm}-${dt.getFullYear()}`;
  }

  formatDuration(minutes: number | null | undefined): string {
    if (minutes == null) return '—';
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  }
}
