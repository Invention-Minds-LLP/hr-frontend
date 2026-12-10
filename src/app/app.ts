import { RouterOutlet } from '@angular/router';
import { Login } from './Login/login/login';
import { Component, inject, ViewChild } from '@angular/core';
import { PrimeNG } from 'primeng/config';
import { Navbar } from "./navbar/navbar";
import { Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { ToastModule } from 'primeng/toast';
import { AnnouncementPopup } from "./announcements/announcement-popup/announcement-popup";
import { Announcement, Announcements } from './services/announcement/announcements';
import { InactivityService } from './services/inactivity.service';
import { AcknowledgePopup } from './grievance/acknowledge-popup/acknowledge-popup';
import { Grievance } from './services/grievance/grievance';
import { readXlsxRows } from './shared/excel';
import { Chart } from 'chart.js/auto';
import 'chartjs-adapter-date-fns';
import { Notifications } from './services/notifications/notifications';
import { NavigationEnd } from '@angular/router';
import { filter } from 'rxjs/operators';
import { DownloadOtpDialog } from './shared/download-otp/download-otp-dialog';
import { ScreenProtectionService } from './shared/screen-protection/screen-protection.service';
import { PayrollAuditService } from './services/payroll-audit/payroll-audit.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Login, Navbar, CommonModule, ToastModule, AnnouncementPopup, AcknowledgePopup, DownloadOtpDialog],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {

  constructor(private router: Router, private svc: Announcements, private inactivityService: InactivityService,
    private ackService: Grievance, private notificationService: Notifications, private screenProtection: ScreenProtectionService,
    private payrollAudit: PayrollAuditService) {
    // Payroll access log: every payroll screen opened is recorded server-side.
    this.payrollAudit.startVisitTracking();
    // DPDP: no copy / screenshots app-wide; the watermark follows the login state.
    this.screenProtection.start();
    this.screenProtection.refreshWatermark();
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => this.screenProtection.refreshWatermark());
  }
  protected title = 'hr-frontend';

  dark = false;
  popupVisible = false;
  pendingComplaint: any = null;
  allPending: any[] = [];
  employeeId: number = Number(localStorage.getItem('empId'));
  role: string = localStorage.getItem('role') || '';
  @ViewChild(AnnouncementPopup)
announcementPopup!: AnnouncementPopup;


  toggleTheme() {
    document.documentElement.classList.toggle('app-dark', this.dark);
  }

  isLoginRoute(): boolean {
    return this.router.url === '/login'; // Adjust this if your login route is different
  }
  isTestRoute(): boolean {
    return this.router.url.includes('/take-test'); // Adjust this if your login route is different
  }
  hideNavbar(): boolean {
    const url = this.router.url;

    // hide if login route
    if (url.includes('/login')) return true;

    // hide if take-test route
    if (url.includes('/take-test')) return true;

    return false;
  }
  private isLoadingPending = false;
  ngOnInit() {
    this.role = this.role.toUpperCase();


    if (this.role === 'HR' || this.role === 'HR MANAGER') {

      // 🔗 Start SSE connection
      this.notificationService.connectStream();

      this.notificationService.notifications$.subscribe((notifications: any[]) => {

        if (!notifications || notifications.length === 0) return;

        const hasAckNotification = notifications.some(n =>
          n.message?.includes('requires acknowledgment')
        );

        if (hasAckNotification) {
          this.loadPendingComplaints();
        }

        const hasAnnouncement = notifications.some(n =>
          n.message === 'NEW_ANNOUNCEMENT'
        );
      
        if (hasAnnouncement) {
          // 👇 call popup method
          this.announcementPopup?.loadAnnouncements();
        }
      });


      // Initial load (page refresh case)
      this.loadPendingComplaints();
    }
  }
  loadPendingComplaints() {
    if (this.popupVisible || this.isLoadingPending) return;

    this.isLoadingPending = true;
    const employeeId = localStorage.getItem('empId');
    this.ackService.getUnacknowledged(Number(employeeId)).subscribe({
      next: (res) => {
        this.allPending = [
          ...res.grievances.map(g => ({ ...g, type: 'GRIEVANCE' })),
          ...res.poshCases.map(p => ({ ...p, type: 'POSH' })),
        ];
        console.log('Pending Complaints:', this.allPending);
        this.showNextPopup();
        this.isLoadingPending = false;
      },
      error: () => {
        this.isLoadingPending = false;
      }
    });
  }

  showNextPopup() {
    if (this.allPending.length > 0) {
      this.pendingComplaint = this.allPending.shift();
      console.log('Showing popup for:', this.pendingComplaint);
      this.popupVisible = true;
    } else {
      this.popupVisible = false;
      this.pendingComplaint = null;
    }
  }

  onPopupClosed(acknowledged: boolean) {
    this.popupVisible = false;
    if (acknowledged) {
      setTimeout(() => this.showNextPopup(), 400); // brief pause before next popup
    }
  }
  isCandidateTestsRoute(): boolean {
    // Candidate-portal routes render without the employee navbar.
    const url = this.router.url;
    return url.startsWith('/candidate-tests') || url.startsWith('/candidate-offers');
  }
  pastData: any[] = [];
  forecastData: any[] = [];
  chart!: Chart;

  // Load past 1-year data
  loadPastData(event: any) {
    const file = event.target.files[0];
    this.readExcel(file, (data) => {
      this.pastData = data;
      this.tryPlot();
    });
  }

  // Load next-30-day forecast data
  loadForecastData(event: any) {
    const file = event.target.files[0];
    this.readExcel(file, (data) => {
      this.forecastData = data;
      this.tryPlot();
    });
  }

  // Excel Reader
  readExcel(file: File, callback: (data: any[]) => void) {
    readXlsxRows(file)
      .then((rows) => callback(rows))
      .catch((e) => console.error('Could not read the Excel file:', e));
  }
  tryPlot() {
    console.log("PAST DATA ROW 1:", this.pastData[0]);
    console.log("FORECAST DATA ROW 1:", this.forecastData[0]);

    if (this.pastData.length === 0 || this.forecastData.length === 0) return;

    // Convert date column correctly
    const pastDates = this.pastData.map(d =>
      this.excelSerialToJSDate(d['Date'])
    );

    const futureDates = this.forecastData.map(d =>
      this.excelSerialToJSDate(d['Date'])
    );

    // Correct column names from your logs
    const pastOPD = this.pastData.map(d => d['OPD_Count']);
    const pastIPD = this.pastData.map(d => d['IPD_Count']);

    const futureOPD = this.forecastData.map(d => d['Forecast_OPD']);
    const futureIPD = this.forecastData.map(d => d['Forecast_IPD']);

    console.log("PAST OPD:", pastOPD);
    console.log("FUTURE OPD:", futureOPD);

    const allDates = [...pastDates, ...futureDates];

    if (this.chart) this.chart.destroy();

    this.chart = new Chart("opdIpdChart", {
      type: 'line',
      data: {
        labels: allDates,
        datasets: [
          {
            label: "Past OPD",
            data: pastOPD,
            borderColor: "blue",
            tension: 0.3
          },
          {
            label: "Past IPD",
            data: pastIPD,
            borderColor: "green",
            tension: 0.3
          },
          {
            label: "Forecast OPD",
            data: [...new Array(pastOPD.length).fill(null), ...futureOPD],
            borderColor: "red",
            borderDash: [5, 5],
            tension: 0.3
          },
          {
            label: "Forecast IPD",
            data: [...new Array(pastIPD.length).fill(null), ...futureIPD],
            borderColor: "orange",
            borderDash: [5, 5],
            tension: 0.3
          }
        ]
      },
      options: {
        responsive: true,
        scales: {
          x: {
            type: 'time',
            time: { unit: 'day', tooltipFormat: 'dd/MM/yyyy' }
          }
        },
        plugins: {
          legend: { position: "bottom" }
        }
      }
    });
  }



  excelSerialToJSDate(serial: number) {
    return new Date((serial - 25569) * 86400 * 1000);
  }


}
