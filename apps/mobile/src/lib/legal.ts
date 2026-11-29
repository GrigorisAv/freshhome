import { useQuery } from '@tanstack/react-query';
import { LEGAL_VERSIONS, type LegalDoc, type LegalInfoDto, type LegalOperatorDto } from '@freshhome/shared';
import legalEl from '@/legal/content.el';
import legalEn from '@/legal/content.en';
import type { LegalDocument } from '@/legal/types';
import { rawRequest } from './http';

export const LEGAL_DOCS: LegalDoc[] = ['terms', 'privacy', 'storage'];
export const isLegalDoc = (v: unknown): v is LegalDoc => typeof v === 'string' && (LEGAL_DOCS as string[]).includes(v);

/** Public (no sign-in needed): the pages must be readable before signing up. */
export const useLegalInfo = () =>
  useQuery({ queryKey: ['legal-info'], queryFn: () => rawRequest<LegalInfoDto>('/app/legal'), staleTime: 10 * 60_000 });

export function legalDocument(doc: LegalDoc, lang: string): LegalDocument {
  return (lang === 'en' ? legalEn : legalEl)[doc];
}

/** Fills {{field}} with the operator details the administrator entered; an empty field shows "—" (never invented). */
export function fillLegal(text: string, operator: LegalOperatorDto | undefined): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
    const v = operator?.[k as keyof LegalOperatorDto];
    return v && v.trim() ? v.trim() : '—';
  });
}

/** True when this user has not accepted the Terms currently published. */
export const needsTermsAcceptance = (accepted: string | null | undefined) => accepted !== LEGAL_VERSIONS.terms;
