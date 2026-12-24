import type { Metadata } from "next";
import Link from "next/link";

import { ExtLink, LegalPage, LegalSection, MailLink } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Privacy Policy — ClipForge",
};

const PROCESSORS: { name: string; purpose: string }[] = [
  { name: "Google Firebase (Authentication, Firestore)", purpose: "sign-in, account and project data" },
  { name: "Cloudflare (Workers AI), Groq", purpose: "transcribing the audio of your videos" },
  { name: "Cloudflare (R2, Stream)", purpose: "storing source videos and clips, video playback" },
  { name: "Vercel", purpose: "hosting the website" },
  { name: "Northflank", purpose: "hosting our API and processing workers" },
  {
    name: "Your browser's notification service (Google, Apple, Mozilla or Microsoft)",
    purpose: "delivering alerts, encrypted, if you turn them on",
  },
  { name: "RapidAPI video downloader", purpose: "fetching a video from a link you paste" },
  { name: "z.ai", purpose: "AI analysis of transcripts to suggest clips, B-roll and music" },
  { name: "Creatomate, Shotstack, Modal", purpose: "rendering clips" },
  { name: "Pexels, Pixabay", purpose: "stock B-roll footage" },
  { name: "Jamendo", purpose: "background music catalog" },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated="December 1, 2026"
      intro={
        <p>
          This policy explains what personal data ClipForge collects, why, who we share it with,
          and the choices you have. It applies to the ClipForge website, dashboard and editor.
        </p>
      }
    >
      <LegalSection title="What we collect">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong className="text-foreground">Account data:</strong> email address, display name,
            optional avatar URL, and sign-in data from Google if you use Google sign-in.
          </li>
          <li>
            <strong className="text-foreground">Your content:</strong> videos you upload or link,
            their audio, transcripts, captions, clips and edits. Videos can contain other
            people&apos;s faces and voices; see &ldquo;Your responsibilities&rdquo; below.
          </li>
          <li>
            <strong className="text-foreground">Connected accounts:</strong> when you connect
            YouTube, TikTok, Instagram or Facebook we store the access tokens those platforms issue
            (encrypted at rest), your account or channel identifier and name, and the posts you
            schedule.
          </li>
          <li>
            <strong className="text-foreground">Usage and billing data:</strong> projects, credit
            usage, plan, upgrade requests, and feedback you send us (including screenshots you
            attach).
          </li>
          <li>
            <strong className="text-foreground">Alerts:</strong> if you turn them on, the address
            your browser gives us for sending them. We delete it when you turn alerts off or sign
            out.
          </li>
          <li>
            <strong className="text-foreground">Technical data:</strong> IP address, browser and
            device information and request logs, kept by our hosting providers for security and
            debugging.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="How we use it, and our legal bases">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            To provide the service you asked for: download, transcribe, analyse and render your
            videos, store clips, and publish them to accounts you connect (performance of our
            contract with you).
          </li>
          <li>
            To run accounts and credits, prevent abuse, and keep ClipForge secure (legitimate
            interests).
          </li>
          <li>To answer support requests and feedback (legitimate interests).</li>
          <li>To meet legal obligations, such as responding to copyright notices (legal obligation).</li>
        </ul>
        <p>
          We do not sell your personal data, share it for cross-context behavioural advertising, or
          use your videos to train AI models of our own.
        </p>
      </LegalSection>

      <LegalSection title="Service providers">
        <p>
          These providers process data on our behalf, only to run ClipForge, under their own terms
          and privacy policies:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          {PROCESSORS.map((p) => (
            <li key={p.name}>
              <strong className="text-foreground">{p.name}</strong>: {p.purpose}
            </li>
          ))}
        </ul>
        <p>
          Some of these providers are in the United States or other countries outside your own.
          Where the law requires it, transfers rely on safeguards such as the European
          Commission&apos;s Standard Contractual Clauses.
        </p>
      </LegalSection>

      <LegalSection title="YouTube and other connected platforms" id="youtube">
        <p>
          ClipForge uses YouTube API Services to publish clips to YouTube channels you connect. By
          connecting YouTube you agree to the{" "}
          <ExtLink href="https://www.youtube.com/t/terms">YouTube Terms of Service</ExtLink>, and
          Google&apos;s handling of your data is covered by the{" "}
          <ExtLink href="https://policies.google.com/privacy">Google Privacy Policy</ExtLink>.
        </p>
        <p>
          We use YouTube, TikTok and Meta data only to show you which account is connected and to
          publish the posts you schedule. You can disconnect an account in ClipForge at any time,
          and you can also revoke our access from{" "}
          <ExtLink href="https://myaccount.google.com/permissions">
            Google&apos;s security settings
          </ExtLink>{" "}
          or the equivalent page of TikTok or Meta. When you disconnect, we delete the stored tokens.
        </p>
      </LegalSection>

      <LegalSection title="Cookies and local storage">
        <p>
          We use cookies and browser storage that are needed to keep you signed in and remember
          choices such as your theme and cookie decision. We do not use advertising cookies or
          third-party analytics trackers. If we add optional analytics, we&apos;ll only set them
          after you accept them in the cookie notice.
        </p>
      </LegalSection>

      <LegalSection title="Retention and deletion">
        <p>
          We keep your content until you delete the project or your account. Deleting a project
          removes its source video, clips and captions from our storage. Copies can remain in
          provider backups for a short period before they are overwritten. Request logs are kept by
          our hosting providers for a limited time.
        </p>
        <p>
          To delete your whole account and its data, use{" "}
          <strong className="text-foreground">Settings → Delete account</strong>. It removes your
          projects, clips, stored videos, scheduled posts, connected accounts and sign-in straight
          away. If you can&apos;t sign in, email <MailLink subject="Delete my account" /> from your
          account&apos;s email address instead.
        </p>
      </LegalSection>

      <LegalSection title="Your rights">
        <p>
          Depending on where you live (including the EU, UK and California), you may have the
          right to access, correct, delete or receive a copy of your personal data, to object to or
          restrict certain processing, and to withdraw consent. To use any of these rights, email{" "}
          <MailLink subject="Privacy request" />. We won&apos;t treat you differently for using
          them. You can also complain to your local data protection authority.
        </p>
      </LegalSection>

      <LegalSection title="Your responsibilities">
        <p>
          If your videos show or name other people, you are responsible for having the right to
          process and publish them. See our{" "}
          <Link href="/terms#rights" className="font-medium text-foreground underline underline-offset-4">
            Terms
          </Link>
          .
        </p>
      </LegalSection>

      <LegalSection title="Children">
        <p>
          ClipForge is not meant for children under 13 and we don&apos;t knowingly collect their
          data. If you think a child has given us personal data, email{" "}
          <MailLink subject="Child account" /> and we&apos;ll delete it.
        </p>
      </LegalSection>

      <LegalSection title="Security">
        <p>
          Data is sent over HTTPS, connected-account tokens are encrypted at rest, and access to
          data is limited by per-user security rules. No system is perfectly secure; if we learn
          of a breach that affects you, we&apos;ll notify you as the law requires.
        </p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>
          We&apos;ll update this page when our practices change and tell you in advance about
          material changes.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          Privacy questions: <MailLink subject="Privacy" />, or the in-app Feedback page.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
