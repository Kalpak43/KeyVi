'use server';

import { revalidatePath } from 'next/cache';
import { getProject, setChatUrl } from '@/lib/projects';

/** The only write the UI can do: attach (or clear) the link to the chat that made the project. */
export async function updateChatUrl(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const raw = String(formData.get('chatUrl') ?? '').trim();
  if (!(await getProject(id))) return;
  if (raw === '') {
    await setChatUrl(id, null);
  } else {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    await setChatUrl(id, url.toString());
  }
  revalidatePath(`/projects/${id}`);
  revalidatePath('/');
}
