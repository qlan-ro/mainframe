import { render, screen } from '@testing-library/react';
import { it, expect } from 'vitest';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { recordAnchor } from '../../projects/consults/exchange-anchors';
import { addConsultLink } from '../../projects/placement/consult-links';
import { ReviewContents } from '../HandOffReview';
import { conversation, reviewOf } from './hand-off-fixtures';

it('lists shared and remote answers only for the session that asked', () => {
  const home = { workerId: getActiveDaemon().id, projectId: 'local', chatId: 'session' };
  recordAnchor(home, JSON.stringify(['shared', 'bot', 'answer']));
  addConsultLink(home, {
    workerId: 'other',
    projectId: 'there',
    homeChatId: 'other-home',
    chatId: 'reply',
    botId: 'remote',
  });
  const view = (chatId: string) => <ReviewContents chatId={chatId} review={reviewOf()} rows={conversation.rows} />;
  const page = render(view('unrelated'));
  expect(screen.queryByText(/shared bot/i)).toBeNull();
  page.rerender(view(home.chatId));
  expect(screen.getByText(/shared bot/i)).toBeVisible();
  expect(screen.getByText(/bot on another worker/i)).toBeVisible();
});

it('separates missing attachments from unfinished answers', () => {
  const review = reviewOf();
  review.losses = [
    { kind: 'attachment', name: 'layout.png' },
    { kind: 'botAnswer', bot: 'Finch', question: 'Which grid?', reason: 'unfinished' },
  ];
  render(<ReviewContents chatId="review" review={review} rows={conversation.rows} />);
  expect(screen.getByText('layout.png')).toBeVisible();
  expect(screen.getByText('Answer incomplete')).toBeVisible();
  expect(screen.getByText('Finch: Which grid?')).toBeVisible();
});
