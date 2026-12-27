import { keepPreviousData, notifyManager, QueryClient, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import type {
  AccessRule,
  AccountsPage,
  AgentTask,
  AlertRule,
  AuditEntry,
  Conversation,
  Device,
  Game,
  Me,
  Persona,
  StreamProfile,
  StreamSession,
} from './types';

// Pages hear about changed data at once. The standard timer of 0 ms can come after the next key press, so a question
// could go out without the persona that was chosen just before it.
notifyManager.setScheduler(queueMicrotask);

/** The first part of every query key. Saving something in a module reloads that module's lists. */
export type Resource =
  | 'me'
  | 'devices'
  | 'games'
  | 'stream-profiles'
  | 'sessions'
  | 'personas'
  | 'conversations'
  | 'agent-tasks'
  | 'alert-rules'
  | 'access-rules';

const useList = <T>(resource: Resource) => useQuery({ queryKey: [resource], queryFn: () => api<T>(`/${resource}`) });

export const useMe = () => useList<Me>('me');
export const useDevices = () => useList<Device[]>('devices');
export const useGames = () => useList<Game[]>('games');
export const useStreamProfiles = () => useList<StreamProfile[]>('stream-profiles');
export const useSessions = () => useList<StreamSession[]>('sessions');
export const usePersonas = () => useList<Persona[]>('personas');
export const useConversations = () => useList<Conversation[]>('conversations');
export const useAgentTasks = () => useList<AgentTask[]>('agent-tasks');
export const useAlertRules = () => useList<AlertRule[]>('alert-rules');
export const useAccessRules = () => useList<AccessRule[]>('access-rules');

/** The server says when a session starts. That message can come while the page is still loading, so a waiting page also asks. */
export const useSession = (id: string) =>
  useQuery({
    queryKey: ['sessions', id],
    queryFn: () => api<StreamSession>(`/sessions/${id}`),
    refetchInterval: ({ state }) => (state.data?.status === 'requested' ? 2_000 : false),
  });

/** Every account of the server. Refused (403) for everybody who is not an admin. */
export const useAccounts = (page: number) =>
  useQuery({ queryKey: ['admin', 'accounts', page], queryFn: () => api<AccountsPage>(`/admin/accounts?page=${page}`), placeholderData: keepPreviousData });

const AUDIT_PAGE = 50;

/** What happened in the account, newest first. Always loaded again, because almost every action adds an entry. */
export const useAuditLog = () =>
  useInfiniteQuery({
    queryKey: ['audit-log'],
    queryFn: ({ pageParam }) => api<AuditEntry[]>(`/audit-log?limit=${AUDIT_PAGE}${pageParam ? `&before=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (page) => (page.length === AUDIT_PAGE ? page.at(-1)!.id : undefined),
    staleTime: 0,
  });

/** One call that changes something, then reloads the lists it affects. */
export function useSave<Input = void, Output = unknown>(save: (input: Input) => Promise<Output>, ...affects: Resource[]) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: save, onSettled: () => reload(queryClient, affects) });
}

/**
 * Loads lists again after a change. A list that is still loading for the first time is waited for: the library would
 * use that request again, and its answer can be older than the change.
 */
export const reload = (queryClient: QueryClient, resources: Resource[]) =>
  Promise.all(
    resources.map(async (resource) => {
      const queryKey = [resource];
      const loading = queryClient.getQueryCache().findAll({ queryKey, fetchStatus: 'fetching' }).filter((query) => query.state.data === undefined);
      // fetch() gives the request that is already on its way.
      await Promise.allSettled(loading.map((query) => query.fetch()));
      await queryClient.invalidateQueries({ queryKey });
    }),
  );

/** Create, change and delete for one module, all built on the same three REST calls. */
export function useResource<Item extends { id: string }, Create extends object, Update extends object = Partial<Create>>(
  resource: Resource,
  ...alsoAffects: Resource[]
) {
  const queryClient = useQueryClient();
  const create = useSave((body: Create) => api<Item>(`/${resource}`, { method: 'POST', body }), resource, ...alsoAffects);
  const update = useMutation({
    mutationFn: ({ id, ...body }: Update & { id: string }) => api<Item>(`/${resource}/${id}`, { method: 'PATCH', body }),
    // The change counts at once, for example a persona that is chosen right before a question is sent.
    // When the server refuses it, the reload brings the old value back.
    onMutate: async ({ id, ...body }) => {
      await queryClient.cancelQueries({ queryKey: [resource] });
      queryClient.setQueryData<Item[]>([resource], (items) => items?.map((item) => (item.id === id ? { ...item, ...body } : item)));
    },
    onSettled: () => reload(queryClient, [resource, ...alsoAffects]),
  });
  const remove = useSave((id: string) => api<void>(`/${resource}/${id}`, { method: 'DELETE' }), resource, ...alsoAffects);
  return { create, update, remove };
}
