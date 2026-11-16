import { updateChatUrl } from '@/app/projects/[id]/actions';

/** Shows the chat link and the one editable field of a project. */
export function ChatLink({ id, chatUrl }: { id: string; chatUrl: string | null }) {
  return (
    <form action={updateChatUrl} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <label htmlFor="chatUrl" className="text-sm text-muted">
        Chat
      </label>
      <input
        id="chatUrl"
        name="chatUrl"
        type="url"
        defaultValue={chatUrl ?? ''}
        placeholder="Paste a link to the chat"
        className="min-w-0 flex-1 rounded-md border border-line bg-card px-2.5 py-1.5 text-sm outline-none focus:border-accent sm:max-w-md"
      />
      <button type="submit" className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white hover:opacity-90">
        Save
      </button>
      {chatUrl && (
        <a href={chatUrl} target="_blank" rel="noreferrer" className="text-sm text-accent hover:underline">
          Open chat ↗
        </a>
      )}
    </form>
  );
}
