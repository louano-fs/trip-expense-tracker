import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { listPeople, removePerson } from '../api/people';
import { ApiError } from '../api/client';
import { PeopleSection } from './PeopleSection';
import { RemovePersonDialog } from './RemovePersonDialog';

// The people API is mocked, so no real network is used.
vi.mock('../api/people', () => ({
  listPeople: vi.fn(),
  addPerson: vi.fn(),
  removePerson: vi.fn(),
}));

const listPeopleMock = vi.mocked(listPeople);
const removePersonMock = vi.mocked(removePerson);

const TRIP_ID = 7;
const SAM = { id: 2, name: 'Sam' };

// Stands in for the people list: a row's Remove button opens the dialog, and Cancel closes it.
function DialogHarness({ onRemoved, onNotFound }: { onRemoved: () => void; onNotFound: () => void }) {
  const [open, setOpen] = useState(true);
  return open ? (
    <RemovePersonDialog
      tripId={TRIP_ID}
      personId={SAM.id}
      personName={SAM.name}
      onCancel={() => setOpen(false)}
      onRemoved={onRemoved}
      onNotFound={onNotFound}
    />
  ) : (
    <p>closed</p>
  );
}

// Renders the real people section, so a remove can be followed to its notice and list.
function renderSection() {
  render(<PeopleSection tripId={TRIP_ID} />);
}

describe('F3 remove person dialog', () => {
  beforeEach(() => {
    listPeopleMock.mockReset();
    removePersonMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  function renderDialog(onRemoved = vi.fn(), onNotFound = vi.fn()) {
    render(<DialogHarness onRemoved={onRemoved} onNotFound={onNotFound} />);
    return screen.getByRole('dialog', { name: 'Remove Sam?' });
  }

  it('F3.AC7 the dialog is modal, is labelled by its title, names the person and says they will be taken off the trip', () => {
    const dialog = renderDialog();

    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(within(dialog).getByRole('heading', { name: 'Remove Sam?' })).toBeTruthy();
    expect(within(dialog).getByText('Sam will be taken off this trip.')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Remove' })).toBeTruthy();
  });

  it('F3.AC7 focus moves to Cancel when the dialog opens', () => {
    const dialog = renderDialog();

    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
  });

  it('F3.AC7 Cancel closes the dialog and makes no removePerson call', async () => {
    const user = userEvent.setup();
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(removePersonMock).not.toHaveBeenCalled();
  });

  it('F3.AC7 Escape closes the dialog as Cancel and makes no removePerson call', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(removePersonMock).not.toHaveBeenCalled();
  });

  it('F3.AC7 Remove calls removePerson once with the trip and person IDs, and both buttons are disabled while it runs', async () => {
    const user = userEvent.setup();
    removePersonMock.mockReturnValue(new Promise(() => undefined));
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));

    expect(removePersonMock).toHaveBeenCalledTimes(1);
    expect(removePersonMock).toHaveBeenCalledWith(TRIP_ID, SAM.id);
    expect((within(dialog).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(dialog).getByRole('button', { name: 'Remove' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('F3.AC8 an in-use response shows the in-use text and only Cancel', async () => {
    const user = userEvent.setup();
    removePersonMock.mockResolvedValue({ result: 'in-use', message: 'Sam is in an expense or payment.' });
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));

    expect(
      await within(dialog).findByText("Sam is in an expense or payment, so they can't be removed."),
    ).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Remove' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
  });

  it('F3.AC8 an in-use person stays listed after Cancel', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValue([SAM]);
    removePersonMock.mockResolvedValue({ result: 'in-use', message: 'in use' });
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Remove Sam' }));
    const dialog = screen.getByRole('dialog', { name: 'Remove Sam?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('Sam')).toBeTruthy();
  });

  it('F3.AC9 a person already gone closes the dialog, refreshes the list and shows the "no longer on this trip" notice', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValueOnce([SAM]).mockResolvedValueOnce([]);
    removePersonMock.mockResolvedValue('not-found');
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Remove Sam' }));
    const dialog = screen.getByRole('dialog', { name: 'Remove Sam?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));

    const notice = await screen.findByRole('status');
    expect(notice.textContent).toBe('Sam is no longer on this trip.');
    expect(await screen.findByText('No people yet. Add the people on this trip to start splitting costs.')).toBeTruthy();
    expect(listPeopleMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('F3.AC7 closing the dialog without removing returns focus to the Remove button of that person', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValue([SAM]);
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Remove Sam' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(removePersonMock).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove Sam' }));
  });
});
