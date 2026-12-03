import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReasonDialog } from './ReasonDialog';

describe('ReasonDialog', () => {
  it('requires a reason before confirming', async () => {
    const onConfirm = vi.fn();
    render(
      <ReasonDialog
        open
        onOpenChange={() => {}}
        title="Reject?"
        description="Explain why"
        confirmLabel="Reject request"
        onConfirm={onConfirm}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reject request' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByText('Please give a reason of at least 5 characters')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Reason/), '  Room needed for exams  ');
    await userEvent.click(screen.getByRole('button', { name: 'Reject request' }));
    expect(onConfirm).toHaveBeenCalledWith('Room needed for exams');
  });
});
