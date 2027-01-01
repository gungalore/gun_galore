// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PhotoDropzone } from './photo-dropzone';

vi.mock('next-intl', async () => (await import('@/lib/test-next-intl')).createNextIntlModuleMock());

function photo(name: string): File {
  return new File(['x'], name, { type: 'image/jpeg' });
}

describe('PhotoDropzone thumbnails', () => {
  beforeEach(() => {
    let next = 0;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => `blob:photo-${next++}`),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
  });

  it('shows a preview for a file that replaced a blurred one', async () => {
    const original = photo('original.jpg');
    const redacted = photo('redacted.jpg');

    const { container, rerender } = render(
      <PhotoDropzone files={[original]} onChange={() => undefined} />,
    );

    await waitFor(() => {
      expect(container.querySelector('img')).toHaveAttribute(
        'src',
        'blob:photo-0',
      );
    });

    rerender(<PhotoDropzone files={[redacted]} onChange={() => undefined} />);

    await waitFor(() => {
      const imgs = container.querySelectorAll('img');
      expect(imgs).toHaveLength(1);
      expect(imgs[0]).toHaveAttribute('src', 'blob:photo-1');
    });
  });

  it('renders the editorial sell variant while keeping the upload prompt', () => {
    const { container } = render(
      <PhotoDropzone
        files={[]}
        onChange={() => undefined}
        maxFiles={10}
        variant="sell"
      />,
    );

    expect(container.querySelector('.sell-photo-dropzone')).not.toBeNull();
    expect(screen.getByText('Add photos')).toBeInTheDocument();
    expect(screen.getByText(/up to 10 photos/)).toBeInTheDocument();
    expect(screen.getByText('First photo is the cover')).toBeInTheDocument();
    expect(screen.getByText('Your cover photo')).toBeInTheDocument();
    expect(container.querySelector('.sell-photo-drop-area')).not.toBeNull();
  });
});
