/** Loads a patient's case from the store and projects it (the read path). */
import { getStore } from "../db";
import { now } from "../clock";
import { notFound } from "../errors";
import { project, type ProjectedCase } from "../projector/project";

export async function loadCase(patientId: string, asOf?: string): Promise<ProjectedCase> {
  const store = getStore();
  const patient = await store.getPatient(patientId);
  if (!patient) throw notFound("Patient", patientId);
  const at = asOf ?? (await now());
  const [events, runs] = await Promise.all([store.listEvents(patientId, { until: at }), store.listRuns(patientId, at)]);
  return project({ patient, events, runs, asOf: at, wallNow: new Date().toISOString() });
}
