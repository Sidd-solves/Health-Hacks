import { describe, expect, it } from "vitest";
import type { CaseState, Document, Order } from "@/shared/types";
import { isConversationDoc, writtenMention } from "./orchestrator";

const doc = (id: string, title: string, source: string, text: string, type: Document["type"] = "visit_note"): Document => ({
  id, patientId: "p", type, title, source: { name: source, status: "demo_data" }, text, receivedAt: "2026-10-14", status: "ready", issues: [], fictional: true,
});
const mri: Order = { id: "o1", label: "MRI right shoulder", kind: "imaging", concernIds: [], state: "requested", citations: [] };

describe("Promise Catcher helpers", () => {
  it("recognizes consented visit transcripts, not phone-call transcripts or ordinary notes", () => {
    expect(isConversationDoc(doc("a", "Visit conversation (ambient transcript)", "Visit conversation (demo)", ""))).toBe(true);
    expect(isConversationDoc(doc("b", "Office visit: shoulder pain", "EHR", ""))).toBe(false);
    expect(isConversationDoc(doc("c", "Phone call (simulated): PT referral", "CareThread call transcript", ""))).toBe(false);
  });
  it("finds the written order only when a non-conversation record names the same test and site", () => {
    const conv = doc("a", "Visit conversation (ambient transcript)", "Visit conversation", "I want to get an MRI of your right shoulder.");
    const note = doc("b", "Office visit", "EHR", "R shoulder pain. Referral to physical therapy placed today.");
    const state = { documents: [conv, note] } as unknown as CaseState;
    expect(writtenMention(mri, state)).toBeNull();
    const order = doc("c", "Order: MRI", "EHR", "Ordered: MRI shoulder without contrast, right.", "order");
    const w = writtenMention(mri, { documents: [conv, note, order] } as unknown as CaseState);
    expect(w?.doc.id).toBe("c");
    expect(order.text.slice(w!.cite.start, w!.cite.end)).toBe(w!.cite.quote);
    const kneeMri = doc("d", "Order: MRI knee", "EHR", "Ordered: MRI left knee.", "order");
    expect(writtenMention(mri, { documents: [conv, kneeMri] } as unknown as CaseState)).toBeNull();
  });
});
