import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import type {
  AccessRule,
  AgentTask,
  AlertRule,
  Conversation,
  Device,
  Game,
  GameSearchResult,
  Me,
  Persona,
  StreamProfile,
  StreamSession,
} from './types';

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

export const useSession = (id: string) =>
  useQuery({ queryKey: ['sessions', id], queryFn: () => api<StreamSession>(`/sessions/${id}`) });

export const useGameSearch = (text: string) =>
  useQuery({
    queryKey: ['game-search', text],
    queryFn: () => api<GameSearchResult[]>(`/games/search?q=${encodeURIComponent(text)}`),
    enabled: text.length >= 2,
    staleTime: 5 * 60_000,
    retry: false,
  });

/** One call that changes something, then reloads the lists it affects. */
export function useSave<Input = void, Output = unknown>(save: (input: Input) => Promise<Output>, ...affects: Resource[]) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: save, onSettled: () => reload(queryClient, affects) });
}

const reload = (queryClient: QueryClient, resources: Resource[]) => Promise.all(resources.map((resource) => queryClient.invalidateQueries({ queryKey: [resource] })));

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
