import { requestUrl } from "obsidian";

// E:LAB Pro: the same key as Vault Tidy Pro unlocks Pro in every E:LAB plugin.
export const API_BASE = "https://vault-tidy.elab-studio.com";
export const PLUGIN_ID = "mindline";
/** Free daily trial without a key (the server enforces it; this is only the number shown before the first run of the day). */
export const TRIAL_RUNS = 3;
/** Opens the E:LAB Pro page. `from` says which link was clicked, so we can count clicks per place (no personal data). */
export function buyUrl(from: string): string {
	return `${API_BASE}/pro?src=${PLUGIN_ID}&from=${from}`;
}
export function utcDay(): string {
	return new Date().toISOString().slice(0, 10);
}
export function newTrialId(): string {
	const c = window.crypto;
	if (c && typeof c.randomUUID === "function") return c.randomUUID();
	const b = new Uint8Array(16);
	c.getRandomValues(b);
	return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Licensed requests send the key; free users send only a random install id for the daily trial. */
export interface Auth {
	key?: string;
	instanceId?: string;
	trialId?: string;
}
export interface TrialInfo {
	kind: string;
	limit: number;
	remaining: number;
	unit: string;
}

export class ProError extends Error {
	constructor(message: string, public status = 0, public limit?: string, public trial?: TrialInfo) {
		super(message);
	}
}

export interface ActivationResult {
	instanceId: string;
	email?: string;
	plan?: string;
}

export async function activateLicense(key: string, instanceName: string): Promise<ActivationResult> {
	const res = await requestUrl({
		url: API_BASE + "/v1/license/activate",
		method: "POST",
		contentType: "application/json",
		body: JSON.stringify({ key: key.trim(), instance_name: instanceName, plugin: PLUGIN_ID }),
		throw: false,
	});
	const j = (res.json ?? {}) as { instanceId?: string; email?: string; plan?: string; error?: string };
	if (res.status >= 400 || !j.instanceId) throw new ProError(j.error || `Activation failed (HTTP ${res.status})`, res.status);
	return { instanceId: j.instanceId, email: j.email, plan: j.plan };
}

export async function deactivateLicense(key: string, instanceId: string): Promise<void> {
	await requestUrl({
		url: API_BASE + "/v1/license/deactivate",
		method: "POST",
		contentType: "application/json",
		body: JSON.stringify({ key, instanceId }),
		throw: false,
	});
}

async function call<T>(auth: Auth, path: string, body: unknown): Promise<T> {
	const headers: Record<string, string> = auth.key && auth.instanceId ? { "X-License-Key": auth.key, "X-Instance-Id": auth.instanceId } : { "X-Trial-Id": auth.trialId ?? "" };
	const res = await requestUrl({
		url: API_BASE + path,
		method: "POST",
		contentType: "application/json",
		headers,
		body: JSON.stringify(body),
		throw: false,
	});
	let j: (T & { error?: string; limit?: string; trial?: TrialInfo }) | null = null;
	try {
		j = res.json as T & { error?: string; limit?: string; trial?: TrialInfo };
	} catch {
		j = null;
	}
	if (res.status >= 400 || !j) throw new ProError(j?.error || `Server error (HTTP ${res.status})`, res.status, j?.limit, j?.trial);
	return j;
}

export interface AiResult {
	text: string;
	remaining?: number;
	trial?: TrialInfo;
}

/** Turns a note into a mind map outline (nested Markdown list). */
export function aiMap(auth: Auth, title: string, text: string) {
	return call<AiResult>(auth, "/v1/mindmap", { mode: "map", title, text });
}

export interface ExpandRequest {
	title: string;
	/** labels from the root down to the branch */
	path: string[];
	children: string[];
	siblings: string[];
}

/** Suggests new child ideas for one branch. Returns a "- " list. */
export function aiExpand(auth: Auth, r: ExpandRequest) {
	return call<AiResult>(auth, "/v1/mindmap", { mode: "expand", ...r });
}
