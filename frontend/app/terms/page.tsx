import type { Metadata } from "next";
import Link from "next/link";

import { ExtLink, LegalPage, LegalSection, MailLink } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Terms of Service — ClipForge",
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      updated="December 1, 2026"
      intro={
        <p>
          These terms govern your use of ClipForge (&ldquo;ClipForge&rdquo;, &ldquo;we&rdquo;,
          &ldquo;us&rdquo;). By creating an account or using the service you agree to them. If you
          don&apos;t agree, don&apos;t use ClipForge.
        </p>
      }
    >
      <LegalSection title="1. The service">
        <p>
          ClipForge turns long-form videos into short-form clips: it transcribes a video, suggests
          moments with an automated score, renders vertical clips with captions, and can schedule
          them to connected social accounts. We may change, suspend or discontinue features at any
          time.
        </p>
      </LegalSection>

      <LegalSection title="2. Eligibility and accounts">
        <p>
          You must be at least 13 years old, and old enough to consent to data processing where you
          live (16 in parts of the EU), to use ClipForge. If you use ClipForge for an organisation,
          you confirm you can bind it to these terms.
        </p>
        <p>
          Keep your sign-in details secure. You are responsible for activity on your account. Tell
          us at <MailLink subject="Account security" /> if you think your account was accessed
          without permission.
        </p>
      </LegalSection>

      <LegalSection title="3. Your content and the rights you need" id="rights">
        <p>
          &ldquo;Your content&rdquo; means videos you upload or link, and the transcripts, captions
          and clips made from them. You keep ownership of your content.
        </p>
        <p>
          <strong className="text-foreground">
            You may only upload or link a video if you own it or have permission from the person who
            does.
          </strong>{" "}
          If you clip someone else&apos;s videos, for example as part of a creator&apos;s clipping
          or affiliate program, you need that creator&apos;s permission and must follow the
          program&apos;s rules. A link being publicly viewable does not give you the right to
          download, edit or republish it. You must also have the rights to anyone&apos;s voice,
          likeness or music that appears in it.
        </p>
        <p>
          You confirm this each time you create a project. We keep a record of that confirmation.
        </p>
        <p>
          You give us a limited, worldwide, non-exclusive licence to host, copy, process, transcribe,
          analyse, render and transmit your content only to run ClipForge for you, including
          publishing to the accounts you connect. This licence ends when you delete the content or
          your account, apart from copies kept for a short time in backups or where the law
          requires us to keep them.
        </p>
      </LegalSection>

      <LegalSection title="4. Acceptable use">
        <p>You must not use ClipForge to:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>infringe copyright, trademark, privacy, publicity or other rights;</li>
          <li>
            process or publish content that is illegal, sexually exploits minors, harasses or
            threatens people, promotes violence or is deliberately deceptive (for example
            impersonation or misleading edits of real people);
          </li>
          <li>publish content that breaks the rules of the platform you post it to;</li>
          <li>
            spam, inflate engagement artificially, or run accounts in ways the destination platform
            prohibits;
          </li>
          <li>
            interfere with, overload, reverse engineer or get around the limits or security of
            ClipForge;
          </li>
          <li>resell or provide access to ClipForge to others without our written agreement.</li>
        </ul>
        <p>
          We may remove content or suspend accounts that break these rules, and report illegal
          content to the authorities where required.
        </p>
      </LegalSection>

      <LegalSection title="5. Copyright complaints and repeat infringers">
        <p>
          We respond to notices of alleged copyright infringement as described in our{" "}
          <Link href="/copyright" className="font-medium text-foreground underline underline-offset-4">
            Copyright Policy
          </Link>
          . We terminate, in appropriate circumstances, the accounts of users who repeatedly
          infringe.
        </p>
      </LegalSection>

      <LegalSection title="6. Credits and plans">
        <p>
          Processing uses credits measured in upload minutes, according to your plan. Plan limits
          and prices are shown on the{" "}
          <Link href="/pricing" className="font-medium text-foreground underline underline-offset-4">
            Pricing
          </Link>{" "}
          page. Upgrades requested through the Billing page are reviewed and applied by our team.
          Unused monthly credits don&apos;t carry over unless your plan says so; credits you
          buy separately do. Credits for failed
          processing may be returned at our discretion. Nothing in these terms limits refund rights
          you have under consumer law.
        </p>
      </LegalSection>

      <LegalSection title="7. Automated output">
        <p>
          Moment selection, transcripts, captions, B-roll, music suggestions and scores are made
          automatically and can be wrong, incomplete or out of context. A score is not a prediction
          or guarantee of views or earnings. Review every clip before you publish it. You are
          responsible for what you publish.
        </p>
      </LegalSection>

      <LegalSection title="8. Third-party services and connected accounts">
        <p>
          When you connect YouTube, TikTok, Instagram or Facebook, ClipForge acts for you through
          those platforms&apos; APIs and you remain bound by their terms. By connecting YouTube you
          also agree to the{" "}
          <ExtLink href="https://www.youtube.com/t/terms">YouTube Terms of Service</ExtLink>. We
          are not responsible for how those platforms treat, rank, moderate or remove your content,
          or for changes to their APIs.
        </p>
        <p>
          Background music from the Jamendo catalog and stock footage from Pexels and Pixabay come
          with their own licences. Check a track&apos;s licence before commercial use.
        </p>
      </LegalSection>

      <LegalSection title="9. Suspension and termination">
        <p>
          You can stop using ClipForge at any time and ask us to delete your account. We may
          suspend or end your access if you break these terms, if required by law, or to protect
          ClipForge, other users or third parties. Where reasonable, we&apos;ll tell you why and
          give you a chance to download your clips first.
        </p>
      </LegalSection>

      <LegalSection title="10. Disclaimers">
        <p>
          ClipForge is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. To the extent the
          law allows, we disclaim all warranties, express or implied, including merchantability,
          fitness for a particular purpose and non-infringement, and we don&apos;t promise the
          service will be uninterrupted, error-free or that output will meet your needs.
        </p>
      </LegalSection>

      <LegalSection title="11. Limitation of liability">
        <p>
          To the extent the law allows, ClipForge is not liable for indirect, incidental, special,
          consequential or punitive damages, or for lost profits, revenue, data or goodwill. Our
          total liability for any claim relating to the service is limited to the greater of the
          amount you paid us in the 12 months before the claim and USD 50. Some places don&apos;t
          allow these limits, so they may not apply to you.
        </p>
      </LegalSection>

      <LegalSection title="12. Indemnity">
        <p>
          If someone makes a claim against us because of content you processed or published with
          ClipForge, or because you broke these terms, you agree to cover our reasonable losses and
          costs arising from that claim, to the extent the law allows.
        </p>
      </LegalSection>

      <LegalSection title="13. Changes to these terms">
        <p>
          We may update these terms. If a change is material we&apos;ll tell you by email or in
          the app before it takes effect. Continuing to use ClipForge after that means you accept
          the new terms.
        </p>
      </LegalSection>

      <LegalSection title="14. Contact">
        <p>
          Questions about these terms: <MailLink subject="Terms of Service" />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
