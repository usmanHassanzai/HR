import { FileText } from 'lucide-react';

/** Settings row on every role dashboard (desktop and mobile share this screen). */
export default function PrivacyPolicyLink() {
  return (
    <a className="app-settings-block privacy-policy-link" href="/privacy">
      <FileText size={18} aria-hidden />
      <span>
        <strong>Privacy Policy</strong>
        <span>How Scorr collects, uses, and deletes your data.</span>
      </span>
    </a>
  );
}
