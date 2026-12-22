'use client';

import { MAX_TITLE_LENGTH, type Conversation } from '@doculens/shared';
import Link, { useLinkStatus } from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { dangerButton, primaryButton, secondaryButton } from '@/components/button';
import { Dialog } from '@/components/dialog';
import { Icon } from '@/components/icons';
import { Menu } from '@/components/menu';
import { TextField } from '@/components/text-field';
import { useToast } from '@/components/toasts';
import { apiRequest, errorMessage } from '@/lib/api';
import { useHydrated } from '@/lib/use-hydrated';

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
        <p role="alert" className="mt-3 text-danger">
          {failure}
        </p>
      )}
    </Dialog>
  );
}

/** Shows that the conversation of the link around it is being loaded. */
function Pending() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden="true"
      className={`size-2 shrink-0 rounded-full bg-faint ${pending ? 'animate-pulse' : 'invisible'}`}
    />
  );
}

interface Editing {
  action: 'rename' | 'delete';
  target: Conversation;
}

interface ListProps {
  conversations: Conversation[];
  onNavigate?: () => void;
  onEdit: (editing: Editing) => void;
}

function List({ conversations, onNavigate, onEdit }: ListProps) {
  const pathname = usePathname();
  if (conversations.length === 0) {
    return <p className="px-3 py-2 text-sm text-muted">Your conversations will be here.</p>;
  }
  return (
    <ul className="space-y-0.5">
      {conversations.map((conversation) => {
        const href = `/app/chat/${conversation.id}`;
        const current = pathname === href;
        return (
          <li
            key={conversation.id}
            className={`flex items-center rounded-lg transition-colors ${current ? 'bg-brand-soft font-medium text-brand-ink' : 'text-muted hover:bg-hover hover:text-ink'}`}
          >
            <Link
              href={href}
              aria-current={current ? 'page' : undefined}
              onClick={onNavigate}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-3 py-2 text-sm focus-visible:-outline-offset-2"
            >
              <span className="min-w-0 flex-1 truncate">{conversation.title}</span>
              <Pending />
            </Link>
            <Menu
              label={`Actions for ${conversation.title}`}
              items={[
                {
                  label: 'Rename',
                  onSelect: () => onEdit({ action: 'rename', target: conversation }),
                },
                {
                  label: 'Delete',
                  danger: true,
                  onSelect: () => onEdit({ action: 'delete', target: conversation }),
                },
              ]}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** A column next to the conversation. On small screens, a drawer that a button opens. */
export function ConversationList({ conversations }: { conversations: Conversation[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const ready = useHydrated();
  const [editing, setEditing] = useState<Editing>();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const close = () => setEditing(undefined);
  function finish() {
    if (editing?.action === 'delete') {
      toast('The conversation was deleted.');
      if (pathname === `/app/chat/${editing.target.id}`) router.replace('/app/chat');
    }
    router.refresh();
    close();
  }

  const newConversation = (className: string) => (
    <Link href="/app/chat" className={`${secondaryButton} py-2 ${className}`}>
      <Icon name="plus" />
      New conversation
    </Link>
  );

  return (
    <>
      <nav
        aria-label="Conversations"
        className="hidden w-64 shrink-0 flex-col border-r border-line bg-surface md:flex"
      >
        <div className="flex p-3">{newConversation('flex-1')}</div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          <List conversations={conversations} onEdit={setEditing} />
        </div>
      </nav>

      <div className="flex gap-2 border-b border-line bg-surface px-4 py-2 md:hidden">
        <button
          type="button"
          disabled={!ready}
          aria-haspopup="dialog"
          onClick={() => setDrawerOpen(true)}
          className={`${secondaryButton} flex-1 py-2`}
        >
          Conversations
        </button>
        {newConversation('flex-1')}
      </div>
      {drawerOpen && (
        <Dialog
          title="Conversations"
          side="left"
          onClose={() => setDrawerOpen(false)}
          actions={
            <button type="button" onClick={() => setDrawerOpen(false)} className={secondaryButton}>
              Close
            </button>
          }
        >
          <nav aria-label="Conversations" className="-mx-3">
            <List
              conversations={conversations}
              onNavigate={() => setDrawerOpen(false)}
              onEdit={setEditing}
            />
          </nav>
        </Dialog>
      )}

      {editing?.action === 'rename' && (
        <RenameDialog conversation={editing.target} onDone={finish} onCancel={close} />
      )}
      {editing?.action === 'delete' && (
        <DeleteDialog conversation={editing.target} onDone={finish} onCancel={close} />
      )}
    </>
  );
}
