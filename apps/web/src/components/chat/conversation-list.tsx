'use client';

import { MAX_TITLE_LENGTH, type Conversation } from '@doculens/shared';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { dangerButton, primaryButton, secondaryButton } from '@/components/button';
import { Dialog } from '@/components/dialog';
import { Menu } from '@/components/menu';
import { TextField } from '@/components/text-field';
import { apiRequest, errorMessage } from '@/lib/api';

interface EditDialogProps {
  conversation: Conversation;
  onDone: () => void;
  onCancel: () => void;
}

function RenameDialog({ conversation, onDone, onCancel }: EditDialogProps) {
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState(false);

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = new FormData(event.currentTarget).get('title');
    setPending(true);
    try {
      await apiRequest('PATCH', `/conversations/${conversation.id}`, { title });
      onDone();
    } catch (err) {
      setFailure(errorMessage(err));
      setPending(false);
    }
  }

  return (
    <Dialog
      title="Rename conversation"
      onClose={onCancel}
      actions={
        <>
          <button type="submit" form="rename" disabled={pending} className={primaryButton}>
            Save
          </button>
          <button type="button" onClick={onCancel} className={secondaryButton}>
            Cancel
          </button>
        </>
      }
    >
      <form id="rename" onSubmit={rename}>
        <TextField
          name="title"
          label="Name"
          defaultValue={conversation.title}
          required
          maxLength={MAX_TITLE_LENGTH}
          error={failure || undefined}
        />
      </form>
    </Dialog>
  );
}

function DeleteDialog({ conversation, onDone, onCancel }: EditDialogProps) {
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState(false);

  async function confirm() {
    setPending(true);
    try {
      await apiRequest('DELETE', `/conversations/${conversation.id}`);
      onDone();
    } catch (err) {
      setFailure(errorMessage(err));
      setPending(false);
    }
  }

  return (
    <Dialog
      title="Delete this conversation?"
      onClose={onCancel}
      actions={
        <>
          <button type="button" onClick={confirm} disabled={pending} className={dangerButton}>
            Delete permanently
          </button>
          <button type="button" onClick={onCancel} className={secondaryButton}>
            Cancel
          </button>
        </>
      }
    >
      <p>“{conversation.title}” and its answers will be removed. Your documents stay.</p>
      {failure && (
        <p role="alert" className="mt-3 text-red-700">
          {failure}
        </p>
      )}
    </Dialog>
  );
}

export function ConversationList({ conversations }: { conversations: Conversation[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const [editing, setEditing] = useState<{ action: 'rename' | 'delete'; target: Conversation }>();
  /** Only matters on small screens, where the list is folded away. */
  const [open, setOpen] = useState(false);

  const close = () => setEditing(undefined);
  function finish() {
    if (editing?.action === 'delete' && pathname === `/app/chat/${editing.target.id}`) {
      router.replace('/app/chat');
    }
    router.refresh();
    close();
  }

  return (
    <nav
      aria-label="Conversations"
      className="flex max-h-[60dvh] shrink-0 flex-col border-b border-stone-200 bg-white md:max-h-none md:w-64 md:border-r md:border-b-0"
    >
      <div className="flex gap-2 p-3">
        <Link
          href="/app/chat"
          onClick={() => setOpen(false)}
          className={`${secondaryButton} flex-1 py-2`}
        >
          New conversation
        </Link>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={`${secondaryButton} py-2 md:hidden`}
        >
          {open ? 'Hide' : 'Earlier'}
        </button>
      </div>
      <ul
        className={`min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 pb-3 md:block ${open ? '' : 'hidden'}`}
      >
        {conversations.map((conversation) => {
          const href = `/app/chat/${conversation.id}`;
          const current = pathname === href;
          return (
            <li
              key={conversation.id}
              className={`flex items-center rounded-lg ${current ? 'bg-stone-100' : 'hover:bg-stone-50'}`}
            >
              <Link
                href={href}
                aria-current={current ? 'page' : undefined}
                onClick={() => setOpen(false)}
                className="min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-stone-900"
              >
                {conversation.title}
              </Link>
              <Menu
                label={`Actions for ${conversation.title}`}
                items={[
                  {
                    label: 'Rename',
                    onSelect: () => setEditing({ action: 'rename', target: conversation }),
                  },
                  {
                    label: 'Delete',
                    danger: true,
                    onSelect: () => setEditing({ action: 'delete', target: conversation }),
                  },
                ]}
              />
            </li>
          );
        })}
      </ul>
      {editing?.action === 'rename' && (
        <RenameDialog conversation={editing.target} onDone={finish} onCancel={close} />
      )}
      {editing?.action === 'delete' && (
        <DeleteDialog conversation={editing.target} onDone={finish} onCancel={close} />
      )}
    </nav>
  );
}
