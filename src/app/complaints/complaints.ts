import { Component, ElementRef, HostListener, Inject, OnInit, PLATFORM_ID, ViewChild } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { SelectModule } from 'primeng/select';
import { DialogModule } from 'primeng/dialog';
import { ModuleGuide } from '../shared/module-guide/module-guide';
import { Posh } from '../services/posh/posh';
import { Grievance } from '../services/grievance/grievance';
import { PoshForm } from '../posh/posh-form/posh-form';
import { PoshHearing } from '../posh/posh-hearing/posh-hearing';
import { GrievanceForm } from '../grievance/grievance-form/grievance-form';

type CaseKind = 'POSH' | 'GRIEVANCE';
type Stage = 'open' | 'progress' | 'closed' | 'rejected';

interface CaseRow {
  key: string;            // unique across both sources, e.g. "POSH-12"
  kind: CaseKind;
  id: number;
  ref: string;            // human reference shown in the list
  headline: string;       // grievance title, or "Complainant → Accused"
  person: string;         // who raised it
  personCode: string;
  status: string;         // raw backend status
  stage: Stage;
  createdAt: string;
  raw: any;
}

// Each source has its own status vocabulary; both collapse into four stages
// so the queue strip can count them together.
const STATUS_META: Record<CaseKind, Record<string, { label: string; stage: Stage }>> = {
  POSH: {
    FILED:               { label: 'Filed',               stage: 'open' },
    UNDER_INVESTIGATION: { label: 'Under investigation', stage: 'progress' },
    CLOSED:              { label: 'Closed',              stage: 'closed' },
    REJECTED:            { label: 'Rejected',            stage: 'rejected' },
  },
  GRIEVANCE: {
    OPEN:      { label: 'Open',      stage: 'open' },
    IN_REVIEW: { label: 'In review', stage: 'progress' },
    RESOLVED:  { label: 'Resolved',  stage: 'closed' },
    REJECTED:  { label: 'Rejected',  stage: 'rejected' },
  },
};

@Component({
  selector: 'app-complaints',
  imports: [CommonModule, FormsModule, SelectModule, DialogModule, ModuleGuide, PoshForm, PoshHearing, GrievanceForm],
  templateUrl: './complaints.html',
  styleUrl: './complaints.css'
})
export class Complaints implements OnInit {
  @ViewChild('drawerClose') drawerClose?: ElementRef<HTMLButtonElement>;

  readonly stages: { key: Stage; label: string }[] = [
    { key: 'open',     label: 'Awaiting action' },
    { key: 'progress', label: 'In progress' },
    { key: 'closed',   label: 'Resolved' },
    { key: 'rejected', label: 'Rejected' },
  ];
  readonly pageSize = 15;

  role = '';
  empId = '';
  isHR = false;

  loading = true;
  loadError = '';
  rows: CaseRow[] = [];

  kindFilter: 'ALL' | CaseKind = 'ALL';
  stageFilter: Stage | null = null;
  search = '';
  page = 0;

  // Drawer
  selected: CaseRow | null = null;
  committeeInfo: any = null;
  loadingCommittee = false;
  ackingCase = false;
  iHaveAcknowledged = false;
  savingStatus = false;
  newComment = '';
  addingComment = false;

  // Dialogs
  showPoshForm = false;
  showGrievanceForm = false;
  showHearings = false;

  constructor(
    private poshService: Posh,
    private grievanceService: Grievance,
    @Inject(PLATFORM_ID) private platformId: object,
  ) {}

  ngOnInit() {
    if (isPlatformBrowser(this.platformId)) {
      this.role = localStorage.getItem('role') || '';
      this.empId = localStorage.getItem('empId') || '';
    }
    this.isHR = this.role === 'HR' || this.role === 'HR Manager';
    this.load();
  }

  load() {
    this.loading = true;
    this.loadError = '';
    let failed: string[] = [];
    forkJoin({
      posh: this.poshService.getAll().pipe(catchError(() => { failed.push('POSH cases'); return of([]); })),
      grievances: this.grievanceService.getAll().pipe(catchError(() => { failed.push('grievances'); return of([]); })),
    }).subscribe(({ posh, grievances }) => {
      const me = Number(this.empId);
      // Same scoping as the old lists: HR sees everything the API returns,
      // everyone else only what they raised themselves.
      const poshCases = this.isHR ? posh : posh.filter((c: any) => c.complainantId === me);
      const griev = this.isHR ? grievances : grievances.filter((g: any) => g.employeeId === me);

      this.rows = [
        ...poshCases.map((c: any) => this.fromPosh(c)),
        ...griev.map((g: any) => this.fromGrievance(g)),
      ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      if (this.selected) {
        this.selected = this.rows.find(r => r.key === this.selected!.key) || null;
      }
      this.loadError = failed.length ? `Couldn't load ${failed.join(' or ')}.` : '';
      this.loading = false;
    });
  }

  private fromPosh(c: any): CaseRow {
    return {
      key: `POSH-${c.id}`,
      kind: 'POSH',
      id: c.id,
      ref: `POSH-${String(c.id).padStart(4, '0')}`,
      headline: `${this.fullName(c.complainant)} → ${this.fullName(c.accused)}`,
      person: this.fullName(c.complainant),
      personCode: c.complainant?.employeeCode || '',
      status: c.status,
      stage: STATUS_META.POSH[c.status]?.stage ?? 'open',
      createdAt: c.createdAt,
      raw: c,
    };
  }

  private fromGrievance(g: any): CaseRow {
    return {
      key: `GRV-${g.id}`,
      kind: 'GRIEVANCE',
      id: g.id,
      ref: `GRV-${String(g.id).padStart(4, '0')}`,
      headline: g.title,
      person: this.fullName(g.employee),
      personCode: g.employee?.employeeCode || '',
      status: g.status,
      stage: STATUS_META.GRIEVANCE[g.status]?.stage ?? 'open',
      createdAt: g.createdAt,
      raw: g,
    };
  }

  fullName(e: any): string {
    if (!e) return '—';
    return `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim() || '—';
  }

  // ── Counts & filtering ─────────────────────────────────────────
  private get kindScoped(): CaseRow[] {
    return this.kindFilter === 'ALL' ? this.rows : this.rows.filter(r => r.kind === this.kindFilter);
  }

  stageCount(stage: Stage): number {
    return this.kindScoped.filter(r => r.stage === stage).length;
  }

  stageSplit(stage: Stage): { posh: number; griev: number } {
    const inStage = this.rows.filter(r => r.stage === stage);
    return {
      posh: inStage.filter(r => r.kind === 'POSH').length,
      griev: inStage.filter(r => r.kind === 'GRIEVANCE').length,
    };
  }

  kindCount(kind: 'ALL' | CaseKind): number {
    return kind === 'ALL' ? this.rows.length : this.rows.filter(r => r.kind === kind).length;
  }

  get filtered(): CaseRow[] {
    const q = this.search.trim().toLowerCase();
    return this.kindScoped.filter(r =>
      (!this.stageFilter || r.stage === this.stageFilter) &&
      (!q || r.headline.toLowerCase().includes(q) || r.ref.toLowerCase().includes(q) ||
        r.person.toLowerCase().includes(q) || r.personCode.toLowerCase().includes(q))
    );
  }

  get pageCount(): number {
    return Math.max(1, Math.ceil(this.filtered.length / this.pageSize));
  }

  get pageRows(): CaseRow[] {
    const start = Math.min(this.page, this.pageCount - 1) * this.pageSize;
    return this.filtered.slice(start, start + this.pageSize);
  }

  setKind(kind: 'ALL' | CaseKind) { this.kindFilter = kind; this.page = 0; }
  toggleStage(stage: Stage) { this.stageFilter = this.stageFilter === stage ? null : stage; this.page = 0; }
  onSearch() { this.page = 0; }
  clearFilters() { this.kindFilter = 'ALL'; this.stageFilter = null; this.search = ''; this.page = 0; }

  statusLabel(r: CaseRow): string {
    return STATUS_META[r.kind][r.status]?.label ?? r.status;
  }

  statusOptions(kind: CaseKind) {
    return Object.entries(STATUS_META[kind]).map(([value, m]) => ({ value, label: m.label }));
  }

  age(dateStr: string): string {
    const days = Math.floor((Date.now() - new Date(dateStr).getTime()) / 86_400_000);
    if (days <= 0) return 'today';
    if (days === 1) return '1 day';
    if (days < 60) return `${days} days`;
    return `${Math.floor(days / 30)} months`;
  }

  // ── Drawer ─────────────────────────────────────────────────────
  open(row: CaseRow) {
    this.selected = row;
    this.newComment = '';
    this.loadCommitteeAcks();
    setTimeout(() => this.drawerClose?.nativeElement.focus());
  }

  closeDrawer() {
    this.selected = null;
    this.committeeInfo = null;
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.selected && !this.showHearings && !this.showPoshForm && !this.showGrievanceForm) {
      this.closeDrawer();
    }
  }

  loadCommitteeAcks() {
    const row = this.selected;
    if (!row) return;
    this.committeeInfo = null;
    this.iHaveAcknowledged = false;
    this.loadingCommittee = true;
    const req = row.kind === 'POSH'
      ? this.poshService.getCommitteeAcks(row.id)
      : this.grievanceService.getCommitteeAcks(row.id);
    req.subscribe({
      next: (info) => {
        if (this.selected?.key !== row.key) return;
        this.committeeInfo = info;
        const me = Number(this.empId);
        this.iHaveAcknowledged = (info?.members || []).some((m: any) => m.employeeId === me && m.acknowledged);
        this.loadingCommittee = false;
      },
      error: () => { this.loadingCommittee = false; },
    });
  }

  iAmACommitteeMember(): boolean {
    const me = Number(this.empId);
    return (this.committeeInfo?.members || []).some((m: any) => m.employeeId === me);
  }

  ackPercent(): number {
    const total = this.committeeInfo?.totalMembers || 0;
    return total ? (this.committeeInfo.acknowledgedCount / total) * 100 : 0;
  }

  acknowledgeCase() {
    const row = this.selected;
    if (!row || this.ackingCase || this.iHaveAcknowledged) return;
    this.ackingCase = true;
    // POSH acknowledgements reuse the grievance acknowledgement endpoint.
    this.grievanceService.createAcknowledgement({
      employeeId: Number(this.empId),
      ...(row.kind === 'POSH' ? { poshCaseId: row.id } : { grievanceId: row.id }),
    }).subscribe({
      next: () => { this.ackingCase = false; this.iHaveAcknowledged = true; this.loadCommitteeAcks(); },
      error: () => { this.ackingCase = false; },
    });
  }

  changeStatus(status: string) {
    const row = this.selected;
    if (!row || status === row.status) return;
    const previous = row.status;
    this.savingStatus = true;
    this.applyStatus(row, status);
    const req = row.kind === 'POSH'
      ? this.poshService.updateStatus(row.id, status)
      : this.grievanceService.updateStatus(row.id, status);
    req.subscribe({
      next: () => { this.savingStatus = false; },
      error: () => { this.savingStatus = false; this.applyStatus(row, previous); },
    });
  }

  private applyStatus(row: CaseRow, status: string) {
    row.status = status;
    row.raw.status = status;
    row.stage = STATUS_META[row.kind][status]?.stage ?? 'open';
  }

  addComment() {
    const row = this.selected;
    if (!row || row.kind !== 'GRIEVANCE' || !this.newComment.trim()) return;
    this.addingComment = true;
    this.grievanceService.addComment(row.id, {
      employeeId: this.empId,
      comment: this.newComment.trim(),
    }).subscribe({
      next: (c) => {
        row.raw.comments = [...(row.raw.comments || []), c];
        this.newComment = '';
        this.addingComment = false;
      },
      error: () => { this.addingComment = false; },
    });
  }

  onPoshSaved() { this.showPoshForm = false; this.load(); }
  onGrievanceSaved() { this.showGrievanceForm = false; this.load(); }
}
