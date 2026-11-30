import { sendKpiEmail } from './kpiEmail';
import { LeaveType, formatLeaveType } from './attendanceHelpers';

interface AdminRecipient {
  email: string;
  name: string;
}

export interface LeaveRequestEmailPayload {
  employee_name: string;
  leave_type: LeaveType;
  leave_custom_type?: string | null;
  start_date: string;
  end_date: string;
  days_count: number;
  reason?: string | null;
  requester_role: string;
  manager_email?: string | null;
  manager_name?: string | null;
  hr_recipients?: AdminRecipient[];
  admin_recipients?: AdminRecipient[];
}

export async function emailLeaveRequestNotifications(payload: LeaveRequestEmailPayload) {
  const typeLabel = formatLeaveType(payload.leave_type, payload.leave_custom_type);
  const reasonLine = payload.reason ? `\nReason: ${payload.reason}` : '';
  const recipients = payload.hr_recipients || [];
  const seen = new Set<string>();

  await Promise.all(
    recipients.map((hr) => {
      const email = hr.email?.trim().toLowerCase();
      if (!email || seen.has(email)) return Promise.resolve();
      seen.add(email);
      return sendKpiEmail(
        hr.email,
        `Leave request from ${payload.employee_name}`,
        `Hi ${hr.name || 'HR'},\n\n${payload.employee_name} has requested ${typeLabel}.\n\nDates: ${payload.start_date} to ${payload.end_date}\nDays: ${payload.days_count}${reasonLine}\n\nThis request is only for HR in your organization. Review it in Scorr under Attendance, then Leave.`
      );
    })
  );
}
