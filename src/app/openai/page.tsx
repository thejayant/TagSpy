import type { Metadata } from "next";
import { OpenAiApp } from "@/components/openai-app";
import { SeoGuide, StructuredData } from "@/components/seo-guide";
import { guideMetadata } from "@/lib/seo";

export const metadata: Metadata = guideMetadata("openai");

export default async function OpenAiPage({ searchParams }: PageProps<"/openai">) {
  const { id, q } = await searchParams;
  const input = typeof id === "string" ? id : typeof q === "string" ? q : undefined;
  return (
    <>
      <StructuredData slug="openai" />
      <OpenAiApp key={input ?? ""} initialId={input} guide={<SeoGuide slug="openai" />} />
    </>
  );
}
