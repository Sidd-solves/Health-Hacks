/**
 * Every threshold and policy the engine uses, in one documented place.
 * Rules read these; nothing hard-codes a magic number elsewhere.
 */
export const CONFIG = {
  /** A task whose window starts within this many days is "due soon". */
  dueSoonDays: 30,

  /**
   * Single target dates ("in 3 months") are due from that date and flagged
   * overdue only after this administrative grace period. Ranges are never
   * extended: their documented end is the end.
   */
  singleDateGraceDays: 30,

  /** Unaccepted ownership transfers older than this go to transfer_pending + supervisor view. */
  transferStaleDays: 3,

  /** A notification not acknowledged within this many days may be escalated one rung. */
  escalationAckDays: 7,

  /** After a person rejects an escalation, wait this many days before proposing another for the same task. */
  escalationCooldownDays: 14,

  /** Prefer an agenda item when a relevant appointment falls within this many days. */
  agendaItemWindowDays: 45,

  /** Requested tests with no result after this many days get a missing_result task (administrative policy). */
  missingResultDays: 21,

  /** A test said out loud in a visit but not ordered or written down is flagged after this many days. */
  spokenOrderGraceDays: 1,

  /** Imaging is often booked weeks out; with no documented timing, its result is expected within this many days (administrative). */
  imagingResultDays: 35,

  /** Referrals/consults with no documented timing: the consult note is expected within this many days (administrative). */
  referralResultDays: 30,

  /** A result counts as "new" on the worklist for this many days after it was recorded. */
  newResultDays: 14,
  /** A lab drawn in clinic at the visit ("drawn in clinic today"): the result is expected within this many days. */
  inClinicDrawResultDays: 2,

  /** Matching: scores at/above this become accepted edges; below -> proposed for human review. */
  matchAcceptThreshold: 0.8,
  /** Matching: scores below this are not linked at all. */
  matchProposeThreshold: 0.45,

  /** Citations: minimum similarity for the fuzzy quote locator (0..1). */
  citationFuzzyThreshold: 0.9,

  /**
   * Quiet-update policy (spec §12): which administrative facts may advance a task
   * without a human, because they never close clinical follow-up on their own.
   * Clinical closure (`verified`) ALWAYS requires a clinician review event.
   */
  quietUpdatePolicy: {
    /** A high-confidence completion match may move a task to `evidence_found` quietly. */
    allowEvidenceFoundWithoutReview: true,
    /** A scheduled (not attended) appointment may be recorded quietly; it never changes the outcome. */
    allowScheduledAppointmentLink: true,
    /**
     * A clinician-authored record that explicitly documents review of the
     * completing result (e.g. "Reviewed MRI ... no further follow-up needed")
     * counts as a documented clinician review and may verify closure. The
     * decision cites that passage and is attributed to the source system.
     */
    allowVerifiedFromDocumentedClinicianReview: true,
  },

  /** Pipeline: model call retries before a run is marked failed + needs review. */
  maxStepRetries: 2,

  /** Pipeline: a single model call that takes longer than this is abandoned (and retried, then marked failed). */
  stepTimeoutMs: Number(process.env.CARETHREAD_STEP_TIMEOUT_MS ?? 90_000),

  /** Upload limits. */
  upload: {
    maxBytes: 8 * 1024 * 1024,
    maxTextChars: 400_000,
    /** Scanned PDFs longer than this are flagged to split instead of being sent to vision whole. */
    maxVisionPages: 15,
    allowedMimeTypes: [
      "text/plain",
      "application/pdf",
      "application/json",
      "application/fhir+json",
      "image/png",
      "image/jpeg",
    ],
  },

  /** Text quality: share of non-printable/garbage characters above which a page is "unreadable". */
  garbageRatioThreshold: 0.3,
} as const;

export type Config = typeof CONFIG;
