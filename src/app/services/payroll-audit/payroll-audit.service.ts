import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { NavigationEnd, Router } from '@angular/router';
import { Observable } from 'rxjs';
import { filter } from 'rxjs/operators';
import { environment } from '../../../environment/environment.prod';
import { AuthSession } from '../auth/auth-session';

export interface PayrollAuditRow {
  id: string;
  at: string;
  kind: 'visit' | 'call';
  module: string;
  action: string;
  method: string;
  path: string;
  statusCode: number;
  denied: boolean;
  durationMs: number;
  ip: string | null;
  userAgent: string | null;
  userId: number | null;
  employeeCode: string | null;
  name: string;
  department: string | null;
  role: string | null;
}

export interface PayrollAuditSummaryRow {
  userId: number | null;
  employeeCode: string | null;
  name: string;
  department: string | null;
  role: string | null;
  visits: number;
  calls: number;
  denied: number;
  firstAt: string;
  lastAt: string;
  modules: string[];
  screens: string[];
}

export interface PayrollAuditFilters {
  from?: string;
  to?: string;
  search?: string;
  module?: string;
  type?: '' | 'visit' | 'call';
  denied?: boolean;
}

/**
 * Payroll screens, by route path → the key the backend logs the visit under
 * (must match PAYROLL_SCREENS in hr-backend/src/lib/payrollAudit.ts).
 */
const PAYROLL_SCREEN_ROUTES: Record<string, string> = {
  '/admin/payroll': 'admin-payroll',
  '/admin/tax-admin': 'tax-admin',
  '/admin/my-tax': 'my-tax',
  '/admin/companies': 'companies',
  '/admin/loans': 'loans',
  '/admin/incentives': 'incentives',
  '/admin/incentive-requests': 'incentive-requests',
  '/admin/payroll-audit': 'payroll-audit',
};

@Injectable({ providedIn: 'root' })
export class PayrollAuditService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private auth = inject(AuthSession);
  private base = environment.apiUrl + '/payroll-audit';
  private tracking = false;
  private lastPath = '';

  /**
   * Report every payroll screen the user opens. The server logs the request
   * itself (who, when, IP, browser), so the call carries nothing else. Only a
   * change of screen counts — query-string changes on the same screen don't.
   */
  startVisitTracking(): void {
    if (this.tracking || !environment.payrollEnabled) return;
    this.tracking = true;
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe((e) => {
      const path = (e as NavigationEnd).urlAfterRedirects.split(/[?#]/)[0];
      if (path === this.lastPath) return;
      this.lastPath = path;
      const screen = PAYROLL_SCREEN_ROUTES[path];
      if (!screen || !this.auth.isLoggedIn() || this.auth.isCandidate()) return;
      this.http.post(`${this.base}/visit/${screen}`, {}).subscribe({ error: () => {} });
    });
  }

  private params(f: PayrollAuditFilters, extra: Record<string, string | number> = {}): HttpParams {
    let p = new HttpParams();
    const all: Record<string, any> = { ...f, denied: f.denied ? 'true' : '', ...extra };
    for (const [k, v] of Object.entries(all)) {
      if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v));
    }
    return p;
  }

  getLogs(f: PayrollAuditFilters, page: number, pageSize: number):
    Observable<{ total: number; page: number; pageSize: number; data: PayrollAuditRow[] }> {
    return this.http.get<any>(`${this.base}/logs`, { params: this.params(f, { page, pageSize }) });
  }

  getSummary(f: PayrollAuditFilters): Observable<{ data: PayrollAuditSummaryRow[]; modules: string[] }> {
    return this.http.get<any>(`${this.base}/summary`, { params: this.params(f) });
  }
}
