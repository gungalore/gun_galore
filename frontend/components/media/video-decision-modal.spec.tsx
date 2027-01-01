// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { VideoDecisionModal } from './video-decision-modal';

vi.mock('next-intl', () => {
  const messages: Record<string, string> = {
    videoDecisionModalAttention: 'Video needs attention',
    videoDecisionModalHeading: 'We could not approve this video',
    videoDecisionModalBody:
      'Your photos are still fine. Your listing can go live with the photos, and the video will appear once approved if you send it for review. Reviews can take up to 24 hours.',
    videoDecisionModalReview: 'Send for admin review',
    videoDecisionModalReupload: 'Upload another video',
    videoDecisionModalDelete: 'Delete video',
  };
  const t = (key: string) => messages[key] ?? key;
  return { useTranslations: () => t };
});

describe('VideoDecisionModal', () => {
  it('offers exactly the three seller paths', () => {
    render(
      <VideoDecisionModal
        reason="It shows a phone number."
        onReupload={() => {}}
        onReview={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(screen.getByText(/phone number/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /upload another video/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /send for admin review/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /delete video/i })).toBeTruthy();
    expect(screen.getByText(/up to 24 hours/i)).toBeTruthy();
  });

  it('calls the chosen path', () => {
    const onReview = vi.fn();
    render(
      <VideoDecisionModal
        reason="Flagged."
        onReupload={() => {}}
        onReview={onReview}
        onDelete={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /send for admin review/i }));
    expect(onReview).toHaveBeenCalledTimes(1);
  });
});
