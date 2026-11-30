import { PartyPopper } from 'lucide-react';
import { CompanyHoliday, holidayDateKey, holidayEnjoyMessage } from '../utils/companyHolidays';

interface HolidayTodayNoticeProps {
  today: CompanyHoliday | null;
  upcoming: CompanyHoliday[];
}

export default function HolidayTodayNotice({ today, upcoming }: HolidayTodayNoticeProps) {
  if (!today && upcoming.length === 0) return null;

  return (
    <section className="holiday-notice" aria-label="Office holidays">
      {today && (
        <>
          <h3>
            <PartyPopper size={18} /> Holiday — {today.name}
          </h3>
          <p>{holidayEnjoyMessage(today.name)} You are not marked absent.</p>
        </>
      )}
      {upcoming.length > 0 && (
        <p className="holiday-notice__upcoming">
          Coming up:{' '}
          {upcoming
            .map((holiday) => `${holiday.name} (${holidayDateKey(holiday.holiday_date)})`)
            .join(' · ')}
        </p>
      )}
    </section>
  );
}
