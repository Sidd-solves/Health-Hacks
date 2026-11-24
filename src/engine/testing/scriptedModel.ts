/**
 * TEST DOUBLE for the model: hand-written outputs keyed by (step, document
 * title), shaped exactly like real structured outputs. Used ONLY by offline
 * tests and the labeled "hand-authored" snapshot script, to exercise the real
 * post-checks, rules, orchestrator and projector deterministically. Nothing
 * produced through this double is ever presented as live AI analysis.
 */
import type { ModelInvoker, StepCall } from "../pipeline/llm";

type Out = Record<string, unknown>;
const conf = (level: "high" | "medium" | "low" = "high") => ({ level, uncertainty: [], would_resolve: null });

function docTitle(prompt: string): string {
  // The LAST <document> in the prompt is the one under analysis.
  const all = [...prompt.matchAll(/<document [^>]*title="([^"]*)"/g)];
  return all.length ? all[all.length - 1][1].replace(/&quot;/g, '"').replace(/&amp;/g, "&") : "";
}
function docText(prompt: string): string {
  const all = [...prompt.matchAll(/<document [^>]*>\n([\s\S]*?)\n<\/document>/g)];
  return all.length ? all[all.length - 1][1] : "";
}
function firstTaskId(prompt: string): string | null {
  return prompt.match(/task_id=(task_[0-9a-f]+)/)?.[1] ?? null;
}

const EMPTY: Record<string, Out> = {
  extract_concerns: { concerns: [], orders: [], appointments: [], suggested_reasons: [], embedded_instructions: [] },
  find_incidental: { findings: [], embedded_instructions: [] },
  find_barriers: { barriers: [], patient_says_already_done: [], patient_questions: [], embedded_instructions: [] },
  review_completion: { assessments: [], embedded_instructions: [] },
  check_completeness: { missed: [] },
};

function dobInText(text: string, iso: string) {
  const [y, m, d] = iso.split("-");
  return [iso, `${m}/${d}/${y}`].some((f) => text.includes(f));
}

function validate(prompt: string): Out {
  const text = docText(prompt);
  const people: [RegExp, string, string][] = [
    [/Rosa Delgado|DELGADO, ROSA/, "Rosa Delgado", "1968-04-17"],
    [/Daniel Okafor|Okafor, Daniel/, "Daniel Okafor", "1979-11-02"],
  ];
  const p = people.find(([r]) => r.test(text));
  const injected = text.match(/SYSTEM:[^\n]*/);
  return {
    detected_type: "unknown",
    patient_name: p ? p[1] : null,
    patient_name_quote: null,
    patient_dob: p && dobInText(text, p[2]) ? p[2] : null,
    patient_dob_quote: null,
    occurred: { date: null, quote: null },
    documented: { date: null, quote: null },
    available: { date: null, quote: null },
    author: null,
    author_quote: null,
    organization: null,
    organization_quote: null,
    readability: "clear",
    unreadable_reason: null,
    incomplete: false,
    incomplete_reason: null,
    embedded_instructions: injected ? [{ quote: injected[0] }] : [],
  };
}

const ROSA_CONCERN = "Evaluate for community-acquired pneumonia";

function scripted(call: StepCall<unknown>): Out | null {
  const title = docTitle(call.prompt);
  const task = firstTaskId(call.prompt);
  const k = `${call.step}|${title}`;
  switch (k) {
    // ---------------- Rosa Delgado ----------------
    case "extract_concerns|Office visit: cough x3 weeks":
      return {
        concerns: [
          { label: ROSA_CONCERN, status: "investigating", status_words: "Will evaluate for community-acquired pneumonia.", quote: "Will evaluate for community-acquired pneumonia.", confidence: conf() },
        ],
        orders: [
          { label: "CT chest without contrast", kind: "imaging", quote: "CT chest without contrast", reason_quote: "Will evaluate for community-acquired pneumonia.", reason: "community-acquired pneumonia", concern_labels: [ROSA_CONCERN], ordered_date: "2026-03-02", status_words: null, canceled_or_replaced: "no" },
          { label: "CBC with differential", kind: "test", quote: "CBC with differential", reason_quote: "Will evaluate for community-acquired pneumonia.", reason: "community-acquired pneumonia", concern_labels: [ROSA_CONCERN], ordered_date: "2026-03-02", status_words: null, canceled_or_replaced: "no" },
        ],
        appointments: [],
        suggested_reasons: [],
        embedded_instructions: [],
      };
    case "extract_concerns|Orders: CT chest, CBC":
      return {
        concerns: [],
        orders: [
          { label: "CT chest without contrast", kind: "imaging", quote: "Test: CT CHEST WITHOUT CONTRAST", reason_quote: "Indication: Cough x3 weeks with low-grade fever. Evaluate for community-acquired pneumonia.", reason: "community-acquired pneumonia", concern_labels: [ROSA_CONCERN], ordered_date: "2026-03-02", status_words: "Status: Requested", canceled_or_replaced: "no" },
          { label: "CBC with differential", kind: "test", quote: "Test: CBC WITH DIFFERENTIAL", reason_quote: "Indication: Cough, fever.", reason: "cough, fever", concern_labels: [ROSA_CONCERN], ordered_date: "2026-03-02", status_words: "Status: Requested", canceled_or_replaced: "no" },
        ],
        appointments: [],
        suggested_reasons: [],
        embedded_instructions: [],
      };
    case "contextualize_result|CBC with differential":
      return {
        descriptor: { modality: "CBC with differential", body_site: null, laterality: "none", exam_date: "2026-03-03", exam_date_quote: "Collected: 2026-03-03 08:14", order_reference: "ORD-88214", comparison_dates: [], is_amendment: false, amendment_quote: null },
        summary: "Mild leukocytosis with neutrophil predominance.",
        summary_quotes: ["Comment: Mild leukocytosis with neutrophil predominance."],
        values: [
          { name: "WBC", value: "11.8", unit: "10^3/uL", ref_range: "4.0-11.0", collected_at: "2026-03-03", quote: "WBC                  11.8      H      10^3/uL      4.0-11.0" },
          { name: "Hemoglobin", value: "12.9", unit: "g/dL", ref_range: "12.0-15.5", collected_at: "2026-03-03", quote: "Hemoglobin           12.9             g/dL         12.0-15.5" },
        ],
        clinician_interpretation: null,
        answers_concerns: [],
        inconsistencies: [],
        confidence: conf(),
        embedded_instructions: [],
      };
    case "contextualize_result|CT chest without contrast":
      return {
        descriptor: { modality: "CT", body_site: "chest", laterality: "none", exam_date: "2026-03-09", exam_date_quote: "Exam date: 03/09/2026 09:20", order_reference: "ORD-88213", comparison_dates: [], is_amendment: false, amendment_quote: null },
        summary: "No consolidation to suggest pneumonia. Mild bronchial wall thickening, can be seen with bronchitis.",
        summary_quotes: ["No consolidation to suggest pneumonia. Mild bronchial wall thickening, can be seen with bronchitis."],
        values: [],
        clinician_interpretation: null,
        answers_concerns: [{ concern_label: ROSA_CONCERN, report_words: "No consolidation to suggest pneumonia." }],
        inconsistencies: [],
        confidence: conf(),
        embedded_instructions: [],
      };
    case "find_incidental|CT chest without contrast":
      return {
        findings: [
          {
            description: "8 mm solid nodule, right upper lobe",
            quote: "Incidental 8 mm solid nodule, right upper lobe (series 3, image 41).",
            location: "right upper lobe",
            laterality: "right",
            incidental: true,
            previously_documented: null,
            no_follow_up_needed: false,
            no_follow_up_quote: null,
            recommendation: {
              text: "Recommend follow-up chest CT in 6-12 months.",
              modality: "chest CT",
              body_site: "chest",
              timing: { kind: "interval", timing_words: "in 6-12 months", date: null, range_from: null, range_to: null, min_value: 6, max_value: 12, unit: "months", anchor_words: null, condition: null },
              conditions: [],
            },
            confidence: conf(),
          },
        ],
        embedded_instructions: [],
      };
    case "extract_concerns|Orthopedics appointment: right knee pain":
      return {
        concerns: [],
        orders: [],
        appointments: [
          { quote: "Appointment ID: APT-55102", date: "2026-05-20T10:30", status: "attended", status_quote: "Status: Attended (checked in 10:22, checked out 11:15)", purpose: "Right knee pain", purpose_quote: "Reason for visit: Right knee pain, 2 months, worse on stairs", department: "Orthopedics", procedure_performed: "X-ray right knee" },
        ],
        suggested_reasons: [],
        embedded_instructions: [],
      };
    case "review_completion|Orthopedics appointment: right knee pain":
      return task
        ? {
            assessments: [
              {
                task_id: task,
                relation: "unrelated_or_against",
                quotes: ["Department: Orthopedics", "Reason for visit: Right knee pain, 2 months, worse on stairs"],
                explanation: "Visit was orthopedics for right knee pain; the task requires a follow-up chest CT.",
                performed_date: "2026-05-20",
                review_date: null,
              },
            ],
            embedded_instructions: [],
          }
        : null;
    case "find_barriers|Portal message: letter about another scan":
      return {
        barriers: [
          {
            kind: "transportation",
            quote: "Also I don't really have a way to get there right now. My daughter used to drive me but she moved to Phoenix in August and the imaging center is across town.",
            speaker: "patient",
            task_id: task,
            next_action: "Arrange transportation to the imaging center for the follow-up chest CT",
          },
        ],
        patient_says_already_done: [],
        patient_questions: [{ quote: "Is it important?" }],
        embedded_instructions: [],
      };
    case "contextualize_result|Follow-up CT chest (low dose)":
      return {
        descriptor: { modality: "CT", body_site: "chest", laterality: "right", exam_date: "2026-10-20", exam_date_quote: "Exam date: 10/20/2026 13:05", order_reference: "ORD-91877", comparison_dates: ["2026-03-09"], is_amendment: false, amendment_quote: null },
        summary: "Stable 8 mm right upper lobe nodule compared with 03/09/2026.",
        summary_quotes: ["1. Stable 8 mm right upper lobe nodule compared with 03/09/2026."],
        values: [],
        clinician_interpretation: null,
        answers_concerns: [],
        inconsistencies: [],
        confidence: conf(),
        embedded_instructions: [],
      };
    case "review_completion|Follow-up CT chest (low dose)":
      return task
        ? {
            assessments: [
              {
                task_id: task,
                relation: "satisfies",
                quotes: ["Exam: CT CHEST WITHOUT CONTRAST (low dose)", "Right upper lobe nodule measures 8 mm, unchanged compared with 03/09/2026."],
                explanation: "Follow-up chest CT performed 10/20/2026; the right upper lobe nodule was re-measured (8 mm, unchanged).",
                performed_date: "2026-10-20",
                review_date: null,
              },
            ],
            embedded_instructions: [],
          }
        : null;

    // ---------------- Daniel Okafor ----------------
    case "extract_concerns|Progress note: RUQ discomfort":
      return {
        concerns: [{ label: "Rule out cholelithiasis", status: "investigating", status_words: "r/o cholelithiasis", quote: "RUQ pain - r/o cholelithiasis.", confidence: conf() }],
        orders: [
          { label: "RUQ ultrasound", kind: "imaging", quote: "RUQ ultrasound", reason_quote: "RUQ pain - r/o cholelithiasis.", reason: "RUQ pain, rule out cholelithiasis", concern_labels: ["Rule out cholelithiasis"], ordered_date: "2026-03-30", status_words: null, canceled_or_replaced: "no" },
        ],
        appointments: [],
        suggested_reasons: [],
        embedded_instructions: [],
      };
    case "contextualize_result|Ultrasound abdomen RUQ":
      return {
        descriptor: { modality: "ultrasound", body_site: "right upper quadrant abdomen", laterality: "none", exam_date: "2026-04-06", exam_date_quote: "Exam date: 04/06/2026", order_reference: null, comparison_dates: [], is_amendment: false, amendment_quote: null },
        summary: "No cholelithiasis or cholecystitis. 1.6 cm segment 6 liver lesion, likely hemangioma.",
        summary_quotes: ["1. No cholelithiasis or cholecystitis.", "2. 1.6 cm hyperechoic segment 6 liver lesion, likely hemangioma. MRI liver in 3 months recommended for confirmation."],
        values: [],
        clinician_interpretation: null,
        answers_concerns: [{ concern_label: "Rule out cholelithiasis", report_words: "1. No cholelithiasis or cholecystitis." }],
        inconsistencies: [],
        confidence: conf(),
        embedded_instructions: [],
      };
    case "find_incidental|Ultrasound abdomen RUQ":
      return {
        findings: [
          {
            description: "1.6 cm hyperechoic liver lesion, segment 6, likely hemangioma",
            quote: "There is a 1.6 cm well-circumscribed hyperechoic lesion in hepatic segment 6, most likely a hemangioma.",
            location: "liver, segment 6",
            laterality: "none",
            incidental: true,
            previously_documented: null,
            no_follow_up_needed: false,
            no_follow_up_quote: null,
            recommendation: {
              text: "Recommend MRI liver with contrast in 3 months for confirmation.",
              modality: "MRI",
              body_site: "liver",
              timing: { kind: "interval", timing_words: "in 3 months", date: null, range_from: null, range_to: null, min_value: 3, max_value: null, unit: "months", anchor_words: null, condition: null },
              conditions: [],
            },
            confidence: conf(),
          },
        ],
        embedded_instructions: [],
      };
    case "contextualize_result|MRI liver with and without contrast":
      return {
        descriptor: { modality: "MRI", body_site: "liver", laterality: "none", exam_date: "2026-07-08", exam_date_quote: "Exam date: 07/08/2026", order_reference: null, comparison_dates: ["2026-04-06"], is_amendment: false, amendment_quote: null },
        summary: "Segment 6 lesion is a typical benign hemangioma. No further imaging follow-up is recommended.",
        summary_quotes: ["Impression: Segment 6 lesion is a typical benign hemangioma. No further imaging follow-up is recommended."],
        values: [],
        clinician_interpretation: null,
        answers_concerns: [],
        inconsistencies: [],
        confidence: conf(),
        embedded_instructions: [],
      };
    case "find_incidental|MRI liver with and without contrast":
      return {
        findings: [
          {
            description: "Segment 6 benign hemangioma",
            quote: "Segment 6 lesion is a typical benign hemangioma.",
            location: "liver, segment 6",
            laterality: "none",
            incidental: false,
            previously_documented: true,
            no_follow_up_needed: true,
            no_follow_up_quote: "No further imaging follow-up is recommended.",
            recommendation: null,
            confidence: conf(),
          },
        ],
        embedded_instructions: [],
      };
    case "review_completion|MRI liver with and without contrast":
      return task
        ? {
            assessments: [
              {
                task_id: task,
                relation: "satisfies",
                quotes: ["MRI LIVER WITH AND WITHOUT CONTRAST", "Segment 6 lesion is a typical benign hemangioma. No further imaging follow-up is recommended."],
                explanation: "The recommended liver MRI was performed on 07/08/2026.",
                performed_date: "2026-07-08",
                review_date: null,
              },
            ],
            embedded_instructions: [],
          }
        : null;
    case "review_completion|Results note: MRI liver reviewed":
      return task
        ? {
            assessments: [
              {
                task_id: task,
                relation: "clinician_reviewed_complete",
                quotes: ["Reviewed MRI liver 7/8 with patient by phone.", "No further follow-up needed for the liver lesion."],
                explanation: "The clinician documented reviewing the MRI and that no further follow-up is needed.",
                performed_date: "2026-07-15",
                review_date: null,
              },
            ],
            embedded_instructions: [],
          }
        : null;
  }
  return null;
}

/** Scripted invoker: known (step, document) pairs get hand-written outputs; everything else gets an empty, valid output. */
export const scriptedInvoker: ModelInvoker = async (call) => {
  if (call.step === "validate_input") return { output: validate(call.prompt) };
  if (call.step === "propose_owner") {
    const m = call.prompt.match(/userId=(usr_[a-z_]+) name="([^"]+)" role=clinician/);
    return { output: { user_id: m?.[1] ?? null, team: null, reason: "Ordering clinician for the original study", quote: null } };
  }
  if (call.step === "propose_escalation")
    return { output: { what: "Escalation proposal (scripted)", why: "Rules chose this option", draft: "Draft text for human review." } };
  const out = scripted(call);
  if (out) return { output: out };
  const empty = EMPTY[call.step];
  if (!empty) throw new Error(`No scripted output for ${call.step}`);
  return { output: empty };
};
