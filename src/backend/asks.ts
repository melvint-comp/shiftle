/**
 * Reply links, stored in the Amplify backend. The app works without them: if the backend is
 * missing or paused, the manager records answers by hand.
 */
const url = import.meta.env.AMPLIFY_BACKEND_URL as string;
const key = import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY as string;

export const linksAvailable = Boolean(url && key);

export interface AskToSend {
  ref: string;
  first_name: string;
  to_label: string;
  from_label?: string;
}
export interface Link {
  ref: string;
  token: string;
}
export interface AskView {
  first_name: string;
  place: string;
  to_label: string;
  from_label: string | null;
  answer: 'yes' | 'no' | null;
  state: 'open' | 'confirmed' | 'stood_down' | 'expired';
}
export interface Status {
  outcome: 'open' | 'confirmed' | 'stood_down';
  expired: boolean;
  answers: Record<string, 'yes' | 'no'>;
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  if (!linksAvailable) throw new Error('Reply links are not set up');
  // Loaded on first use, so the rota opens without waiting for it.
  // The data-only client: with no accounts, the full SDK's sign-in code would be dead weight.
  const { PostgrestClient } = await import('@aws-amplifygen3/postgrest-js');
  client ??= new PostgrestClient(`${url.replace(/\/$/, '')}/rest`, { headers: { apikey: key } }) as unknown as Rpc;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Timed out')), 20_000);
  });
  try {
    const { data, error } = await Promise.race([client.rpc(name, args), timeout]);
    if (error) throw new Error(error.message);
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}
interface Rpc {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}
let client: Rpc | undefined;

export const createRequest = (place: string, asks: AskToSend[]) =>
  rpc<{ manage_token: string; links: Link[] }>('create_request', { p_place: place, p_asks: asks });
export const addAsks = (manage: string, place: string, asks: AskToSend[]) =>
  rpc<Link[]>('add_asks', { p_manage: manage, p_place: place, p_asks: asks });
export const viewAsk = (token: string) => rpc<AskView | null>('view_ask', { p_token: token });
export const answerAsk = (token: string, yes: boolean) =>
  rpc<AskView | null>('answer_ask', { p_token: token, p_yes: yes });
export const requestStatus = (manage: string) => rpc<Status | null>('request_status', { p_manage: manage });
export const withdrawAsks = (manage: string, refs: string[]) =>
  rpc<void>('withdraw_asks', { p_manage: manage, p_refs: refs });
/** False if one of these people has just taken back their yes. */
export const confirmRequest = (manage: string, refs: string[]) =>
  rpc<boolean>('confirm_request', { p_manage: manage, p_refs: refs });
export const standDownRequest = (manage: string) => rpc<void>('stand_down_request', { p_manage: manage });
