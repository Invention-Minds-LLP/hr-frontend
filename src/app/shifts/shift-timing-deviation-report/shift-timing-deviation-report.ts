import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CardModule } from 'primeng/card';
import { DatePickerModule } from 'primeng/datepicker';
import { TooltipModule } from 'primeng/tooltip';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { saveAs } from 'file-saver';
import { Shifts, TimingDeviationParams } from '../../services/shifts/shifts';

/**
 * HR report: employees who repeatedly don't keep their shift timing (late
 * arrival / early leaving), under conditions HR picks per run. Only matching
 * employees are listed; expand a row for the day-wise difference.
 */
@Component({
  selector: 'app-shift-timing-deviation-report',
  standalone: true,
  imports: [CommonModule, FormsModule, CardModule, DatePickerModule, TooltipModule, ToastModule],
  providers: [MessageService],
  templateUrl: './shift-timing-deviation-report.html',
  styleUrl: './shift-timing-deviation-report.css'
})
export class ShiftTimingDeviationReport implements OnInit {
  selectedMonth: Date = new Date();
  mode: 'TOTAL' | 'CONSECUTIVE' = 'TOTAL';
  minDays = 3;
  check: 'LATE' | 'EARLY' | 'BOTH' = 'BOTH';
  lateGrace = 15;
  earlyGrace = 0;
  departmentId: number | null = null;

  data: any = null;
  departments: { id: number; name: string }[] = [];
  loading = false;
  exporting = false;
  searchText = '';
  filteredRows: any[] = [];
  expanded = new Set<number>();

  constructor(private shiftsService: Shifts, private toast: MessageService) {}

  ngOnInit(): void {
    this.load();
  }

  private params(): TimingDeviationParams {
    const d = this.selectedMonth || new Date();
    const clamp = (v: any, def: number, min: number, max: number) => {
      const n = Number(v);
      return Number.isFinite(n) && v !== null && v !== '' ? Math.min(max, Math.max(min, Math.round(n))) : def;
    };
    this.minDays = clamp(this.minDays, 3, 1, 31);
    this.lateGrace = clamp(this.lateGrace, 15, 0, 240);
    this.earlyGrace = clamp(this.earlyGrace, 0, 0, 240);
    const p: TimingDeviationParams = {
      month: d.getMonth() + 1,
      year: d.getFullYear(),
      mode: this.mode,
      minDays: this.minDays,
      check: this.check,
      lateGrace: this.lateGrace,
      earlyGrace: this.earlyGrace,
    };
    if (this.departmentId) p.departmentId = this.departmentId;
    return p;
  }

  load(): void {
    this.loading = true;
    this.data = null;
    this.expanded.clear();
    this.shiftsService.getTimingDeviationReport(this.params()).subscribe({
      next: (res) => {
        this.data = res;
        this.departments = res.departments || [];
        this.applySearch();
        this.loading = false;
      },
      error: () => {
        this.loading = false;
        this.toast.add({ severity: 'error', summary: 'Failed', detail: 'Could not load the report.' });
      }
    });
  }

  export(): void {
    this.exporting = true;
    this.shiftsService.exportTimingDeviationReport(this.params()).subscribe({
      next: (blob) => {
        const label = this.data?.monthLabel || 'report';
        saveAs(blob, `shift-timing-deviation-${String(label).replace(/\s+/g, '-').toLowerCase()}.xlsx`);
        this.exporting = false;
      },
      error: () => {
        this.exporting = false;
        this.toast.add({ severity: 'error', summary: 'Export failed', detail: 'Could not generate the Excel file.' });
      }
    });
  }

  onSearch(event: Event): void {
    this.searchText = (event.target as HTMLInputElement).value.toLowerCase();
    this.applySearch();
  }

  private applySearch(): void {
    const q = this.searchText.trim();
    this.filteredRows = (this.data?.rows || []).filter((r: any) =>
      !q || [r.name, r.employeeCode, r.department].some(v => String(v || '').toLowerCase().includes(q)));
  }

  toggle(row: any): void {
    if (this.expanded.has(row.employeeId)) this.expanded.delete(row.employeeId);
    else this.expanded.add(row.employeeId);
  }

  /** 42 → "42 min", 95 → "1 h 35 min" */
  mins(m: number | null): string {
    if (m === null || m === undefined) return '—';
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `${h} h ${r} min` : `${h} h`;
  }

  fmtDate(iso: string): string {
    const [y, m, d] = iso.split('-');
    return `${d}-${m}-${y}`;
  }
}
