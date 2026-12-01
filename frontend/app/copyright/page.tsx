import type { Metadata } from "next";

import { LegalPage, LegalSection, MailLink } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Copyright Policy — ClipForge",
};

export default function CopyrightPage() {
  return (
    <LegalPage
      title="Copyright Policy"
      updated="December 1, 2026"
      intro={
        <p>
          ClipForge respects the rights of creators. Users may only process videos they own or have
          permission to use. This page explains how rights holders can report infringing material,
          how users can respond, and what happens to repeat infringers. It follows the notice and
          counter-notice process of the U.S. Digital Millennium Copyright Act (17 U.S.C. § 512).
        </p>
      }
    >
      <LegalSection title="Reporting infringement">
        <p>
          If you believe material processed or published with ClipForge infringes your copyright,
          send a written notice to <MailLink subject="Copyright notice" /> that includes:
        </p>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>your physical or electronic signature, or that of someone authorised to act for you;</li>
          <li>identification of the copyrighted work you say is infringed;</li>
          <li>
            identification of the infringing material and enough information for us to find it, such
            as the ClipForge link, the published post URL, or the source video URL;
          </li>
          <li>your name, postal address, telephone number and email address;</li>
          <li>
            a statement that you have a good-faith belief the use is not authorised by the copyright
            owner, its agent or the law;
          </li>
          <li>
            a statement, under penalty of perjury, that the information in the notice is accurate and
            that you are the copyright owner or authorised to act for the owner.
          </li>
        </ol>
        <p>
          We act on valid notices promptly, usually by removing or disabling access to the material
          and telling the user who processed it. Clips that have already been published to YouTube,
          TikTok, Instagram or Facebook live on those platforms: to have them taken down there, also
          use that platform&apos;s own copyright reporting tool.
        </p>
        <p>
          Knowingly misrepresenting that material is infringing can make you liable for damages.
        </p>
      </LegalSection>

      <LegalSection title="Counter-notice">
        <p>
          If your material was removed and you believe that was a mistake or that you have the
          right to use it, you can send a counter-notice to <MailLink subject="Copyright counter-notice" />{" "}
          that includes:
        </p>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>your physical or electronic signature;</li>
          <li>identification of the removed material and where it appeared before removal;</li>
          <li>
            a statement, under penalty of perjury, that you have a good-faith belief the material
            was removed by mistake or misidentification;
          </li>
          <li>
            your name, address and telephone number, and a statement that you consent to the
            jurisdiction of the federal district court for your address (or, if you are outside the
            United States, any judicial district in which ClipForge may be found), and that you will
            accept service of process from the person who sent the original notice.
          </li>
        </ol>
        <p>
          We forward valid counter-notices to the person who sent the original notice. Unless they
          tell us within 10 business days that they have filed a court action, we may restore the
          material within 10 to 14 business days.
        </p>
      </LegalSection>

      <LegalSection title="Repeat infringers">
        <p>
          We keep a record of valid copyright notices against each account. Accounts that receive
          repeated valid notices, or that we otherwise find to be repeatedly infringing, are
          terminated in appropriate circumstances.
        </p>
      </LegalSection>

      <LegalSection title="Clipping other creators">
        <p>
          Clipping another creator&apos;s video needs their permission, for example through a
          clipping or affiliate program they run. Fair use and similar exceptions depend on the
          facts of each case and are not something ClipForge can decide for you. When in doubt, ask
          the creator or get legal advice before you publish.
        </p>
      </LegalSection>

      <LegalSection title="Other rights">
        <p>
          For trademark, privacy, likeness or other complaints about content processed with
          ClipForge, email <MailLink subject="Content complaint" /> with the details and we&apos;ll
          review it.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
