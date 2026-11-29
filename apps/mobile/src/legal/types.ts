import type { LegalDoc } from '@freshhome/shared';

export interface LegalSection {
  title: string;
  /** Paragraphs; a paragraph starting with "• " is shown as a bullet. {{field}} = operator detail. */
  body: string[];
}

export interface LegalDocument {
  title: string;
  intro: string;
  sections: LegalSection[];
}

export type LegalContent = Record<LegalDoc, LegalDocument>;
