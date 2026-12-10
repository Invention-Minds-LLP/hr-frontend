import { Component, OnInit, inject } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TooltipModule } from 'primeng/tooltip';
import { ModuleGuide } from '../shared/module-guide/module-guide';
import {
  PayrollAuditFilters,
  PayrollAuditRow,
  PayrollAuditService,
  PayrollAuditSummaryRow,
} from '../services/payroll-audit/payroll-audit.service';

/** Payroll security audit: who opened which payroll screen and called which payroll API, when. */
@Component({
  selector: 'app-payroll-audit',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule, ButtonModule, InputTextModule, TooltipModule, DatePipe, ModuleGuide],
  template: `
    <div class="guide">
      <app-module-guide
        title="Payroll Access Log"
        subtitle="Every payroll screen opened and every payroll API called — by whom (EMP ID), when, from where."
        [points]="[
          { label: 'Activity', desc: 'One line per screen visit or API call, newest first. Red rows were refused (no session or no permission).' },
          { label: 'By Employee', desc: 'For each person: first and last access, screens opened, API calls, refusals and modules touched.' },
          { label: 'Kept for a year', desc: 'Payroll activity is kept longer than other logs. Payslip and Form 16 downloads also appear in Download Logs with the reason given.' }
        ]">
      </app-module-guide>
    </div>

    <div class="pa">
      <div class="pa__filters">
        <input pInputText type="date" [(ngModel)]="f.from" aria-label="From date" />
        <input pInputText type="date" [(ngModel)]="f.to" aria-label="To date" />
        <input pInputText type="text" placeholder="EMP ID or name" [(ngModel)]="f.search" (keyup.enter)="reload()" />
        <select class="pa__select" [(ngModel)]="f.module" aria-label="Module">
          <option value="">All modules</option>
          @for (m of modules; track m) { <option [value]="m">{{ m }}</option> }
        </select>
        <select class="pa__select" [(ngModel)]="f.type" aria-label="Type">
          <option value="">Visits + API calls</option>
          <option value="visit">Screen visits only</option>
          <option value="call">API calls only</option>
        </select>
        <label class="pa__check"><input type="checkbox" [(ngModel)]="f.denied" /> Refused only</label>
        <button pButton type="button" icon="pi pi-search" label="Apply" (click)="reload()"></button>
      </div>

      <div class="pa__tabs">
        <button class="pa__tab" [class.active]="tab === 'activity'" (click)="setTab('activity')">Activity ({{ total }})</button>
        <button class="pa__tab" [class.active]="tab === 'people'" (click)="setTab('people')">By Employee ({{ summary.length }})</button>
      </div>

      @if (tab === 'activity') {
        <p-table [value]="rows" [lazy]="true" [paginator]="true" [rows]="pageSize" [totalRecords]="total" [loading]="loading"
                 [rowsPerPageOptions]="[25, 50, 100]" (onLazyLoad)="onPage($event)" [first]="(page - 1) * pageSize"
                 styleClass="p-datatable-sm" [rowTrackBy]="trackRow">
          <ng-template pTemplate="header">
            <tr><th>When</th><th>EMP ID</th><th>Employee</th><th>Type</th><th>Module</th><th>Action</th><th>Result</th><th>IP</th></tr>
          </ng-template>
          <ng-template pTemplate="body" let-r>
            <tr [class.pa__denied]="r.denied">
              <td class="pa__nowrap">{{ r.at | date: 'dd MMM yyyy, hh:mm:ss a' }}</td>
              <td class="pa__code">{{ r.employeeCode || '—' }}</td>
              <td><b>{{ r.name }}</b><div class="pa__muted">{{ r.department || '' }}{{ r.role ? ' · ' + r.role : '' }}</div></td>
              <td><span class="pa__kind" [class.visit]="r.kind === 'visit'">{{ r.kind === 'visit' ? 'Screen' : 'API' }}</span></td>
              <td>{{ r.module }}</td>
              <td>{{ r.action }}<div class="pa__muted pa__path" [pTooltip]="r.userAgent || ''">{{ r.method }} {{ r.path }}</div></td>
              <td>{{ statusText(r.statusCode) }}</td>
              <td class="pa__nowrap">{{ r.ip || '—' }}</td>
            </tr>
          </ng-template>
          <ng-template pTemplate="emptymessage">
            <tr><td colspan="8" class="pa__muted">No payroll activity for this filter.</td></tr>
          </ng-template>
        </p-table>
      } @else {
        <p-table [value]="summary" [loading]="loading" styleClass="p-datatable-sm" [paginator]="summary.length > 25" [rows]="25">
          <ng-template pTemplate="header">
            <tr><th>EMP ID</th><th>Employee</th><th>Screens opened</th><th>API calls</th><th>Refused</th><th>First access</th><th>Last access</th><th>Modules</th></tr>
          </ng-template>
          <ng-template pTemplate="body" let-s>
            <tr [class.pa__denied]="s.denied > 0">
              <td class="pa__code">{{ s.employeeCode || '—' }}</td>
              <td><b>{{ s.name }}</b><div class="pa__muted">{{ s.department || '' }}{{ s.role ? ' · ' + s.role : '' }}</div></td>
              <td>{{ s.visits }}@if (s.screens.length) {<div class="pa__muted">{{ s.screens.join(', ') }}</div>}</td>
              <td>{{ s.calls }}</td>
              <td>{{ s.denied }}</td>
              <td class="pa__nowrap">{{ s.firstAt | date: 'dd MMM yyyy, hh:mm a' }}</td>
              <td class="pa__nowrap">{{ s.lastAt | date: 'dd MMM yyyy, hh:mm a' }}</td>
              <td>{{ s.modules.join(', ') }}</td>
            </tr>
          </ng-template>
          <ng-template pTemplate="emptymessage">
            <tr><td colspan="8" class="pa__muted">Nobody touched payroll in this period.</td></tr>
          </ng-template>
        </p-table>
      }
      @if (error) { <p class="pa__error">{{ error }}</p> }
    </div>
  `,
  styles: [`
    .pa { padding: 16px; }
    .pa__filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }
    .pa__select { height: 38px; padding: 0 10px; border: 1px solid #d1d5db; border-radius: 6px; background: #fff; }
    .pa__check { display: flex; align-items: center; gap: 6px; font-size: 14px; }
    .pa__tabs { display: flex; gap: 8px; margin-bottom: 12px; }
    .pa__tab { padding: 8px 16px; border: 1px solid #d1d5db; border-radius: 8px; background: #fff; cursor: pointer; font-weight: 600; }
    .pa__tab.active { background: #3b0764; border-color: #3b0764; color: #fff; }
    .pa__muted { font-size: 12px; opacity: .7; }
    .pa__path { font-family: monospace; word-break: break-all; }
    .pa__code { font-family: monospace; white-space: nowrap; }
    .pa__nowrap { white-space: nowrap; }
    .pa__kind { font-size: 12px; padding: 2px 8px; border-radius: 10px; background: #e0e7ff; color: #3730a3; }
    .pa__kind.visit { background: #dcfce7; color: #166534; }
    :host ::ng-deep tr.pa__denied > td { background: #fef2f2; color: #991b1b; }
    .pa__error { color: #c2410c; }
  `],
})
export class PayrollAudit implements OnInit {
  private svc = inject(PayrollAuditService);

  tab: 'activity' | 'people' = 'activity';
  f: PayrollAuditFilters = { from: this.isoDay(-7), to: this.isoDay(0), search: '', module: '', type: '', denied: false };
  modules: string[] = [];

  rows: PayrollAuditRow[] = [];
  total = 0;
  page = 1;
  pageSize = 50;
  summary: PayrollAuditSummaryRow[] = [];
  loading = false;
  error = '';

  ngOnInit(): void {
    this.reload();
  }

  setTab(tab: 'activity' | 'people'): void {
    this.tab = tab;
  }

  /** Re-run both views for the current filters (the tab counts show both). */
  reload(): void {
    this.loadLogs(1);
    this.loadSummary();
  }

  onPage(e: any): void {
    const size = e.rows ?? this.pageSize;
    const page = Math.floor((e.first ?? 0) / size) + 1;
    if (page !== this.page || size !== this.pageSize) {
      this.pageSize = size;
      this.loadLogs(page);
    }
  }

  private loadLogs(page: number): void {
    this.loading = true;
    this.error = '';
    this.page = page;
    this.svc.getLogs(this.f, page, this.pageSize).subscribe({
      next: (res) => { this.rows = res.data; this.total = res.total; this.loading = false; },
      error: (e) => { this.loading = false; this.error = e?.error?.error || 'Could not load the payroll access log.'; },
    });
  }

  private loadSummary(): void {
    this.svc.getSummary(this.f).subscribe({
      next: (res) => { this.summary = res.data; this.modules = res.modules; },
      error: (e) => { this.error = e?.error?.error || 'Could not load the summary.'; },
    });
  }

  statusText(code: number): string {
    if (code === 401) return 'Refused — not signed in';
    if (code === 403) return 'Refused — no permission';
    if (code >= 500) return `Server error (${code})`;
    if (code >= 400) return `Failed (${code})`;
    return 'OK';
  }

  trackRow = (_: number, r: PayrollAuditRow) => r.id;

  private isoDay(offset: number): string {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
}
