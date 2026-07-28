'use client';

import {
  CardSplitAccordion,
  type AccordionItemData,
} from '@/components/ui/card-split-accordion';
import { Shield, Snowflake, ArrowLeftRight, FileText, Layers } from 'lucide-react';

const FAQ_ITEMS: AccordionItemData[] = [
  {
    id: 1,
    title: 'What is A-Pass (CVI)?',
    icon: <Shield className="size-4 text-brand md:size-5" />,
    content:
      'A-Pass is the Cleanverse Verified Identity credential. It carries tier, group, country tags, freeze status, and expiry — bound to a wallet and re-checked before every transfer, not only at onboarding.',
  },
  {
    id: 2,
    title: 'What is an A-Token (CVA)?',
    icon: <Layers className="size-4 text-brand md:size-5" />,
    content:
      'An A-Token is a Cleanverse Verified Asset — a compliant RWA token launched with programmable rules (min_tier, countries, group, blacklist). CleanACE mints it on Monad once apply status reaches ISSUED.',
  },
  {
    id: 3,
    title: 'Why check every transfer?',
    icon: <ArrowLeftRight className="size-4 text-brand md:size-5" />,
    content:
      'Tokenized RWAs break when any wallet can receive them. Marketplace take, portfolio transfer, and on-chain CompliantRWAToken hooks all call verify_apass so ineligible or frozen wallets never settle.',
  },
  {
    id: 4,
    title: 'Freeze, restore & Travel Rule',
    icon: <Snowflake className="size-4 text-brand md:size-5" />,
    content:
      'Compliance can freeze an A-Pass (status 2) on Cleanverse and setStatus on Monad with explorer-linked txs. Settlement metadata exports via download_travel_rule for auditor-ready reports.',
  },
  {
    id: 5,
    title: 'Mock ↔ live Cleanverse',
    icon: <FileText className="size-4 text-brand md:size-5" />,
    content:
      'Build offline with CLEANVERSE_MODE=mock (1:1 Cooperate API v5.6 surface). Flip to live for UAT smoke and real requestIds — same adapter, zero frontend rewrites.',
  },
];

export function LandingFaq() {
  return <CardSplitAccordion items={FAQ_ITEMS} />;
}
