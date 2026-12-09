import { useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import ThemeToggle from './ThemeToggle';
import ScorrWordmark from './ScorrWordmark';
import '../styles/landing.css';

/**
 * Public privacy policy. No auth, no database.
 * Route: /privacy
 * Account-deletion anchor: /privacy#delete-account
 */
export default function PrivacyPolicyPage() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Privacy Policy — Scorr';

    const scrollToHash = () => {
      if (window.location.hash !== '#delete-account') return;
      document.getElementById('delete-account')?.scrollIntoView({ block: 'start' });
    };
    scrollToHash();
    const frame = window.requestAnimationFrame(scrollToHash);
    return () => {
      window.cancelAnimationFrame(frame);
      document.title = previousTitle;
    };
  }, []);

  return (
    <div className="landing-page privacy-policy">
      <header className="landing-nav privacy-policy__nav">
        <a href="/" className="landing-nav__home" aria-label="Scorr home">
          <ScorrWordmark className="landing-nav__logo" variant="header" />
        </a>
        <ThemeToggle compact />
      </header>

      <main className="privacy-policy__main">
        <a href="/" className="privacy-policy__back">
          <ArrowLeft size={16} /> Back to Scorr
        </a>

        <h1>Scorr Privacy Policy</h1>
        <p className="privacy-policy__updated">Last updated: December 9, 2026</p>

        <p>
          Scorr (&quot;we&quot;, &quot;our&quot;, &quot;us&quot;) is operated by Walfia.ai. Scorr is a KPI, performance,
          attendance and rewards platform used by companies to manage their employees. This policy explains what
          data we collect, why, and your choices.
        </p>

        <h2>1. Information We Collect</h2>
        <ul>
          <li>
            Account information: name, email address, phone number, job role, department and company, entered by
            you or your employer.
          </li>
          <li>Performance data: KPI scores, goals, tasks, team scores and bonus percentages.</li>
          <li>Attendance data: clock-in/clock-out times and shift details.</li>
          <li>
            Location data: precise location, used only for automatic attendance (geofence). Location is checked
            only from 1 hour before your shift starts until 1 hour after it ends, including when the app is closed
            or not in use, so you can be clocked in automatically when you enter your office zone. You can turn
            off location permission at any time in your device settings and clock in manually.
          </li>
          <li>
            Device information: device type, operating system and app version, for app functionality and
            troubleshooting.
          </li>
        </ul>

        <h2>2. How We Use Information</h2>
        <ul>
          <li>To provide Scorr&apos;s features: KPI tracking, attendance, scores and bonus calculation.</li>
          <li>
            To let your employer (company admin, HR, managers and team leads) view and manage performance and
            attendance.
          </li>
          <li>To maintain security, prevent fraud and fix problems.</li>
        </ul>
        <p>We do not sell your personal data. We do not use your data for advertising.</p>

        <h2>3. Sharing of Information</h2>
        <ul>
          <li>With your employer: your company&apos;s authorized users can see your performance and attendance data.</li>
          <li>
            With service providers that host and run Scorr (e.g., cloud hosting and database providers), only to
            operate the service.
          </li>
          <li>When required by law.</li>
        </ul>

        <h2>4. Data Security</h2>
        <p>
          Data is encrypted in transit (HTTPS) and stored with access controls. Only authorized users of your
          company can access your company&apos;s data.
        </p>

        <h2>5. Data Retention</h2>
        <p>
          We keep your data while your account is active. When an account is deleted, personal data is deleted
          within 30 days, except where we must keep it by law.
        </p>

        <section id="delete-account">
          <h2>6. Delete Your Account</h2>
          <p>You can request deletion of your Scorr account and its data at any time:</p>
          <ol>
            <li>
              Email <a href="mailto:info@walfia.ai">info@walfia.ai</a> with the subject &quot;Delete my Scorr
              account&quot;.
            </li>
            <li>Include the email address registered with your account and your company name.</li>
            <li>
              We will verify your request and delete your account and personal data (profile, scores, attendance
              and location records) within 30 days.
            </li>
          </ol>
          <p>Your employer&apos;s admin can also delete your account from inside Scorr.</p>
        </section>

        <h2>7. Your Rights</h2>
        <p>You can request access to, correction of, or deletion of your personal data by contacting us.</p>

        <h2>8. Children</h2>
        <p>Scorr is for employees and businesses only and is not intended for anyone under 18.</p>

        <h2>9. Changes to This Policy</h2>
        <p>
          We may update this policy. Changes will be posted on this page with a new &quot;Last updated&quot; date.
        </p>

        <h2>10. Contact Us</h2>
        <p>
          Walfia.ai
          <br />
          Email: <a href="mailto:info@walfia.ai">info@walfia.ai</a>
          <br />
          Address: Bahria Town, Karachi, Pakistan
          <br />
          Website: <a href="https://scorr.walfia.ai">https://scorr.walfia.ai</a>
        </p>
      </main>
    </div>
  );
}
