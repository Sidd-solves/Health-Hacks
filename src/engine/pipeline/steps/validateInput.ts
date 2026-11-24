/**
 * validate_input: reads a raw document and reports what it is, whose it is,
 * its four dates (each with a verbatim quote, or null), readability and
 * embedded instructions. Deterministic checks (hash duplicate, empty text,
 * garbage ratio, injection patterns, exact name+DOB patient match) run in
 * ingest.ts and are combined with this output there.
 */
import { z } from "zod";
import { MODELS } from "@/shared/ai";
import { runStep, SHARED_RULES, wrapDocument } from "../llm";
import { EmbeddedInstructions } from "./common";

export const PROMPT_VERSION = "validate_input@3";

const DatedQuote = z.object({
  date: z.string().nullable().describe("ISO date YYYY-MM-DD (or YYYY-MM-DDTHH:MM) exactly as stated in the text, else null"),
  quote: z.string().nullable().describe("verbatim text the date was read from, else null"),
});

export const ValidateOutput = z.object({
  detected_type: z
    .enum([
      "visit_note",
      "order",
      "imaging_report",
      "lab_report",
      "consult_note",
      "referral",
      "appointment",
      "discharge",
      "patient_message",
      "correspondence",
      "outside_record",
      "fhir_resource",
      "unknown",
    ]),
  patient_name: z.string().nullable().describe("patient name exactly as written, else null"),
  patient_name_quote: z.string().nullable(),
  patient_dob: z.string().nullable().describe("date of birth as ISO YYYY-MM-DD, else null"),
  patient_dob_quote: z.string().nullable(),
  occurred: DatedQuote.describe("when the documented event (visit/exam/collection/message) happened"),
  documented: DatedQuote.describe("when it was written/signed/reported"),
  available: DatedQuote.describe("when it was released/made available, if stated"),
  author: z.string().nullable(),
  author_quote: z.string().nullable(),
  organization: z.string().nullable(),
  organization_quote: z.string().nullable(),
  readability: z.enum(["clear", "partly_unreadable", "unreadable"]),
  unreadable_reason: z.string().nullable(),
  incomplete: z.boolean().describe("true if the document is visibly truncated or missing pages/sections"),
  incomplete_reason: z.string().nullable(),
  embedded_instructions: EmbeddedInstructions,
});
export type ValidateOutput = z.infer<typeof ValidateOutput>;

const SYSTEM = `${SHARED_RULES}

Task: validate one incoming record before it joins a patient's case.
Report the document type, the patient identifiers as written, and four DIFFERENT dates:
- occurred: when the visit/exam/collection/message actually happened
- documented: when it was written, signed or reported
- available: when it was released, if stated
Do not copy one date into another field unless the text says they are the same. If a date is not written, return null for both date and quote.
A report that merely mentions an older exam (e.g. "compared with 03/09/2026") does not make that the occurred date.
Readability: "unreadable" if most of the text is garbled (OCR noise), "partly_unreadable" if some passages are illegible.`;

export async function runValidateInput(
  doc: { id: string; type: string; title?: string; text: string; receivedAt: string },
  ctx: { patientId: string; trigger: string },
) {
  return runStep(
    {
      step: "validate_input",
      model: MODELS.extraction,
      promptVersion: PROMPT_VERSION,
      effort: "low",
      system: SYSTEM,
      prompt: `Validate this record.\n\n${wrapDocument({ id: doc.id, type: doc.type, title: doc.title, receivedAt: doc.receivedAt, text: doc.text })}`,
      schema: ValidateOutput,
      maxTokens: 4000,
    },
    { patientId: ctx.patientId, trigger: ctx.trigger, inputDocumentIds: [doc.id] },
  );
}
