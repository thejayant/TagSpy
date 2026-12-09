"use client";

import { useEffect, useState } from "react";
import { brandByName } from "@/lib/brands";
import type { OpenAiInstall, OpenAiPixel, OpenAiReport as Report } from "@/lib/openai/types";
import { BrandGlyph, Icon, SiteFooter, SiteHeader, formatDateTime, useShare } from "./chrome";
import { Row, Section } from "./ga4-report";
import { SearchPanel, useInspect } from "./inspect";
import { SupportNudge } from "./support";

const STANDARD_EVENTS = ["page_viewed", "contents_viewed", "items_added", "checkout_started", "order_created", "lead_created", "registration_completed", "appointment_scheduled", "subscription_created", "trial_started"];
/** Fields the SDK hashes on its own when automatic advanced matching is on (from the public SDK). */
const AAM_FIELDS = ["email", "phone number", "first name", "last name", "zip code"];

export function OpenAiApp({ initialId, guide }: { initialId?: string; guide?: React.ReactNode }) {
  const [value, setValue] = useState(initialId ?? "");
  const inspect = useInspect<Report>("openai");
  const { state, run } = inspect;
  const share = useShare();
  const report = state.result?.model ?? null;

  useEffect(() => {
    if (initialId) void run(initialId);
  }, [initialId, run]);

  useEffect(() => {
    if (!report) return;
    const url = `/openai?id=${encodeURIComponent(report.target)}`;
    if (report.target !== "pasted page source" && window.location.pathname + window.location.search !== url) window.history.replaceState(null, "", url);
  }, [report]);

  return (
    <>
      <SiteHeader />
      <main>
        <div className="page">
          <SearchPanel mode="openai" compact={!!report} value={value} onChange={setValue} onSubmit={(input) => void run(input)} inspect={inspect} onPick={(id) => { setValue(id); void run(id); }} sampleId="idealsteelbuildingsofca.com" />
          {report && <OpenAiReport report={report} refreshing={state.status === "running"} onRefresh={() => void run(report.target, { fresh: true })} onShare={() => share(`${window.location.origin}/openai?id=${encodeURIComponent(report.target)}`, `OpenAI pixel on ${report.target}`)} />}
          {report && <SupportNudge tool="openai" />}
          {guide}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

function OpenAiReport({ report: r, refreshing, onRefresh, onShare }: { report: Report; refreshing: boolean; onRefresh: () => void; onShare: () => void }) {
  const brand = brandByName("OpenAI");
  return (
    <div className="report">
      <header className="summary">
        <div className="summary-id">
          {brand && <BrandGlyph brand={brand} size="large" />}
          <div>
            <p className="eyebrow">OpenAI Ads pixel (ChatGPT Ads)</p>
            <h2 className="mono">{r.pixels.length === 1 ? r.pixels[0].pixelId : `${r.pixels.length} pixels`}</h2>
            <p className="muted">{r.target}{r.scanned.length ? ` · scanned ${r.scanned.join(", ")}` : ""} · Read {formatDateTime(r.fetchedAt)}</p>
          </div>
        </div>
        <div className="summary-actions">
          <button type="button" className="btn" onClick={onRefresh} disabled={refreshing} aria-label="Refresh">{refreshing ? <span className="spinner" aria-hidden="true" /> : <Icon name="refresh" className="sm" />}</button>
          <button type="button" className="btn" onClick={onShare} aria-label="Share"><Icon name="ios_share" className="sm" /></button>
        </div>
      </header>
      {r.pixels.map((pixel) => <PixelSection key={pixel.pixelId} pixel={pixel} several={r.pixels.length > 1} />)}
      <p className="content-foot">TagSpy reads the pixel&apos;s public config from bzrcdn.openai.com and the code that installs it. Events sent server-side through OpenAI&apos;s Conversions API are not visible from outside.</p>
    </div>
  );
}

function findings(pixel: OpenAiPixel): { tone: "warn" | "info" | "good"; text: string }[] {
  const out: { tone: "warn" | "info" | "good"; text: string }[] = [];
  const live = pixel.installs.filter((install) => !install.paused);
  if (!pixel.config.found && pixel.config.url) out.push({ tone: "warn", text: "OpenAI has no public config for this ID. It may be mistyped or deleted; the SDK still loads but matching settings are unknown." });
  if (live.some((install) => install.debug)) out.push({ tone: "warn", text: "debug: true is on in production. The SDK logs every action, including event data, to visitors' browser consoles." });
  if (pixel.config.automaticAdvancedMatching && live.length && live.every((install) => install.consent === "not managed")) out.push({ tone: "warn", text: "Automatic advanced matching is on but the page never calls oaiq(\"consent\", …). The SDK hashes form data it finds without waiting for consent." });
  if (live.length && !live.some((install) => install.events.length)) out.push({ tone: "info", text: "No oaiq(\"measure\", …) calls in the code TagSpy read. Conversions may come from the Conversions API or from code loaded later." });
  if (live.some((install) => install.consent === "denied then granted" || install.consent === "denied by default")) out.push({ tone: "good", text: "Consent is handled: measurement starts denied until the visitor agrees." });
  return out;
}

function PixelSection({ pixel, several }: { pixel: OpenAiPixel; several: boolean }) {
  const notes = findings(pixel);
  const aam = pixel.config.automaticAdvancedMatching;
  return (
    <>
      {notes.length > 0 && (
        <div className="list list-pad">{notes.map((note, index) => <div className="list-row" key={index}><Icon name={note.tone === "warn" ? "warning" : note.tone === "good" ? "check_circle" : "info"} className="sm" />{note.text}</div>)}</div>
      )}
      <Section id={`config-${pixel.pixelId}`} color="green" title={several ? `Pixel ${pixel.pixelId}` : "Pixel config"}>
        <Row icon="cloud_done" title="Public config" description={pixel.config.url ? (pixel.config.found ? "OpenAI serves a config for this pixel, so it is live." : "No config found for this pixel ID.") : "The pixel ID is set by a variable, so its config could not be read."}
          side={<span className={`badge ${pixel.config.found ? "badge-primary" : ""}`}>{pixel.config.found ? "Live" : "Not found"}</span>}>
          {pixel.config.raw ? <pre className="mono small" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{JSON.stringify(pixel.config.raw, null, 2)}</pre> : undefined}
        </Row>
        <Row icon="person_search" title="Automatic advanced matching" description="The SDK finds customer details in the page by itself, hashes them (SHA-256) and sends them to improve conversion matching."
          toggle={aam ?? false} chips={aam ? <>{AAM_FIELDS.map((item) => <span className="chip" key={item}>{item}</span>)}</> : undefined} />
      </Section>
      <Section id={`installs-${pixel.pixelId}`} color="blue" title="Installs & events">
        {pixel.installs.length ? pixel.installs.map((install, index) => <InstallRow key={index} install={install} />) : <p className="muted">Only the pixel ID was given, so no install was read. Enter the website to see how it is installed.</p>}
      </Section>
    </>
  );
}

function InstallRow({ install }: { install: OpenAiInstall }) {
  return (
    <Row icon={install.method === "GTM template" ? "extension" : install.method === "image tag" ? "image" : "code"} title={install.where}
      description={`${install.method}${install.paused ? " · paused" : ""} · consent ${install.consent}${install.debug ? " · debug on" : ""}`}
      side={<span className="badge badge-primary">{install.events.length ? `${install.events.length} events` : "No events"}</span>}
      chips={<>{install.userFields.map((item) => <span className="chip" key={item}>{item}</span>)}{install.debug && <span className="chip chip-warn">debug</span>}</>}>
      {install.events.length ? (
        <div className="list-rows">{install.events.map((event, index) => (
          <div className="list-row" key={index}>
            <Icon name="flag" className="sm" /><code>{event.customName ? `custom: ${event.customName}` : event.name}</code>
            <span className="right muted small">{STANDARD_EVENTS.includes(event.name) ? "standard event" : event.name === "custom" ? "custom event" : "non-standard name"}{event.dataType ? ` · type ${event.dataType}` : ""}</span>
          </div>
        ))}</div>
      ) : undefined}
    </Row>
  );
}
