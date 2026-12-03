import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addPerson, listPeople, removePerson } from '../api/people';
import { ApiError } from '../api/client';
import { PeopleSection } from './PeopleSection';

// The people API is mocked, so no real network is used.
vi.mock('../api/people', () => ({
  listPeople: vi.fn(),
  addPerson: vi.fn(),
  removePerson: vi.fn(),
}));

const listPeopleMock = vi.mocked(listPeople);
const addPersonMock = vi.mocked(addPerson);
const removePersonMock = vi.mocked(removePerson);

const TRIP_ID = 7;

function nameField() {
  return screen.getByLabelText('Name') as HTMLInputElement;
}

// The names shown in the list, in the order they are rendered.
function namesInList(): string[] {
  const list = screen.getByRole('list');
  return within(list)
    .getAllByRole('listitem')
    .map((item) => item.querySelector('span')?.textContent ?? '');
}

function renderSection() {
  render(<PeopleSection tripId={TRIP_ID} />);
}

describe('F3 People section', () => {
  beforeEach(() => {
    listPeopleMock.mockReset();
    addPersonMock.mockReset();
    removePersonMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('F3.AC1 a valid name calls addPerson and shows the new name at the end of the list', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValue([{ id: 1, name: 'Ann' }]);
    addPersonMock.mockResolvedValue({ ok: true, person: { id: 2, name: 'Sam' } });
    renderSection();

    await user.type(await screen.findByLabelText('Name'), 'Sam');
    await user.click(screen.getByRole('button', { name: 'Add person' }));

    expect(addPersonMock).toHaveBeenCalledWith(TRIP_ID, 'Sam');
    expect(await screen.findByText('Sam')).toBeTruthy();
    expect(namesInList()).toEqual(['Ann', 'Sam']);
    expect(nameField().value).toBe('');
  });

  it('F3.AC1 pressing Enter in the name field submits the form', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValue([]);
    addPersonMock.mockResolvedValue({ ok: true, person: { id: 3, name: 'Lee' } });
    renderSection();

    await user.type(await screen.findByLabelText('Name'), 'Lee{Enter}');

    expect(addPersonMock).toHaveBeenCalledWith(TRIP_ID, 'Lee');
    expect(await screen.findByText('Lee')).toBeTruthy();
  });

  it('F3.AC1 a double click sends one request and the button is disabled with a busy label while adding', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValue([]);
    addPersonMock.mockReturnValue(new Promise(() => undefined));
    renderSection();

    await user.type(await screen.findByLabelText('Name'), 'Sam');
    await user.dblClick(screen.getByRole('button', { name: 'Add person' }));

    const busy = await screen.findByRole('button', { name: 'Adding person...' });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    expect(addPersonMock).toHaveBeenCalledTimes(1);
  });

  it('F3.AC2 a blank name shows "Enter a name." linked to the field, calls nothing, and keeps focus on the field', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValue([{ id: 1, name: 'Ann' }]);
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Add person' }));

    const error = await screen.findByText('Enter a name.');
    expect(addPersonMock).not.toHaveBeenCalled();
    expect(nameField().getAttribute('aria-describedby')).toBe(error.id);
    expect(document.activeElement).toBe(nameField());
  });

  it('F3.AC2 a name of only spaces shows "Enter a name." and calls nothing', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValue([]);
    renderSection();

    await user.type(await screen.findByLabelText('Name'), '     {Enter}');

    expect(await screen.findByText('Enter a name.')).toBeTruthy();
    expect(addPersonMock).not.toHaveBeenCalled();
  });

  it('F3.AC2 the name "  Sam  " is sent trimmed as Sam', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValue([]);
    addPersonMock.mockResolvedValue({ ok: true, person: { id: 4, name: 'Sam' } });
    renderSection();

    await user.type(await screen.findByLabelText('Name'), '  Sam  {Enter}');

    expect(addPersonMock).toHaveBeenCalledWith(TRIP_ID, 'Sam');
  });

  it('F3.AC3 101 characters shows "Name must be 100 characters or fewer." and calls nothing', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValue([]);
    renderSection();

    await user.type(await screen.findByLabelText('Name'), 'a'.repeat(101));
    await user.click(screen.getByRole('button', { name: 'Add person' }));

    expect(await screen.findByText('Name must be 100 characters or fewer.')).toBeTruthy();
    expect(addPersonMock).not.toHaveBeenCalled();
  });

  it('F3.AC3 exactly 100 characters is sent to addPerson', async () => {
    const user = userEvent.setup();
    const name = 'a'.repeat(100);
    listPeopleMock.mockResolvedValue([]);
    addPersonMock.mockResolvedValue({ ok: true, person: { id: 5, name } });
    renderSection();

    await user.type(await screen.findByLabelText('Name'), `${name}{Enter}`);

    expect(addPersonMock).toHaveBeenCalledWith(TRIP_ID, name);
  });

  it('F3.AC4 a duplicate name shows the server message under the field and keeps the typed name', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValue([{ id: 1, name: 'Sam' }]);
    addPersonMock.mockResolvedValue({
      ok: false,
      field: 'name',
      message: 'Someone with this name is already on this trip.',
    });
    renderSection();

    await user.type(await screen.findByLabelText('Name'), 'sam{Enter}');

    const error = await screen.findByText('Someone with this name is already on this trip.');
    expect(nameField().getAttribute('aria-describedby')).toBe(error.id);
    expect(nameField().value).toBe('sam');
    expect(document.activeElement).toBe(nameField());
    expect(namesInList()).toEqual(['Sam']);
  });

  it('F3.AC5 three people are listed in the order returned', async () => {
    listPeopleMock.mockResolvedValue([
      { id: 3, name: 'Zed' },
      { id: 1, name: 'Ann' },
      { id: 2, name: 'Mo' },
    ]);
    renderSection();

    await screen.findByRole('list');

    expect(namesInList()).toEqual(['Zed', 'Ann', 'Mo']);
  });

  it('F3.AC5 each row has a Remove button labelled with the person name', async () => {
    listPeopleMock.mockResolvedValue([{ id: 1, name: 'Ann' }]);
    renderSection();

    expect(await screen.findByRole('button', { name: 'Remove Ann' })).toBeTruthy();
  });

  it('F3.AC7 after a confirmed remove the notice "Sam removed from the trip." shows and the row is gone', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValue([
      { id: 1, name: 'Ann' },
      { id: 2, name: 'Sam' },
    ]);
    removePersonMock.mockResolvedValue('removed');
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Remove Sam' }));
    const dialog = screen.getByRole('dialog', { name: 'Remove Sam?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));

    const notice = await screen.findByRole('status');
    expect(notice.textContent).toBe('Sam removed from the trip.');
    expect(removePersonMock).toHaveBeenCalledWith(TRIP_ID, 2);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(namesInList()).toEqual(['Ann']);
  });

  it('F3.AC7 a failed remove shows "Couldn\'t remove Sam. Please try again." in the dialog and keeps Sam listed', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValue([
      { id: 1, name: 'Ann' },
      { id: 2, name: 'Sam' },
    ]);
    removePersonMock.mockRejectedValue(new ApiError(500, 'Something went wrong. Please try again.', null, null));
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Remove Sam' }));
    const dialog = screen.getByRole('dialog', { name: 'Remove Sam?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toBe("Couldn't remove Sam. Please try again.");
    expect(screen.getByRole('dialog', { name: 'Remove Sam?' })).toBeTruthy();
    expect((within(dialog).getByRole('button', { name: 'Remove' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole('status')).toBeNull();
    expect(namesInList()).toEqual(['Ann', 'Sam']);
  });

  it('F2.AC9 a 401 on the list calls onSessionEnded and shows no failure message', async () => {
    const onSessionEnded = vi.fn();
    listPeopleMock.mockRejectedValue(new ApiError(401, 'Unauthorized', null, null));
    render(<PeopleSection tripId={TRIP_ID} onSessionEnded={onSessionEnded} />);

    await waitFor(() => expect(onSessionEnded).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('F2.AC12 a 404 on the list calls onTripGone so the trip page shows not-found', async () => {
    const onTripGone = vi.fn();
    listPeopleMock.mockRejectedValue(new ApiError(404, 'Not found', null, null));
    render(<PeopleSection tripId={TRIP_ID} onTripGone={onTripGone} />);

    await waitFor(() => expect(onTripGone).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('F2.AC9 a 401 on remove calls onSessionEnded and does not show "Couldn\'t remove"', async () => {
    const user = userEvent.setup();
    const onSessionEnded = vi.fn();
    listPeopleMock.mockResolvedValue([{ id: 2, name: 'Sam' }]);
    removePersonMock.mockRejectedValue(new ApiError(401, 'Unauthorized', null, null));
    render(<PeopleSection tripId={TRIP_ID} onSessionEnded={onSessionEnded} />);

    await user.click(await screen.findByRole('button', { name: 'Remove Sam' }));
    const dialog = screen.getByRole('dialog', { name: 'Remove Sam?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(onSessionEnded).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Couldn't remove Sam. Please try again.")).toBeNull();
  });

  it('F3.AC7 a 404 on remove refreshes the list, and a 404 on that refresh calls onTripGone', async () => {
    const user = userEvent.setup();
    const onTripGone = vi.fn();
    listPeopleMock
      .mockResolvedValueOnce([{ id: 2, name: 'Sam' }])
      .mockRejectedValueOnce(new ApiError(404, 'Not found', null, null));
    removePersonMock.mockResolvedValue('not-found');
    render(<PeopleSection tripId={TRIP_ID} onTripGone={onTripGone} />);

    await user.click(await screen.findByRole('button', { name: 'Remove Sam' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Remove Sam?' })).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(onTripGone).toHaveBeenCalledTimes(1));
  });

  it('F3.AC5 shows "Loading people…" while the list loads', () => {
    listPeopleMock.mockReturnValue(new Promise(() => undefined));
    renderSection();

    expect(screen.getByText('Loading people…')).toBeTruthy();
  });

  it('F3.AC5 a failed load shows "Couldn\'t load people." with a Try again button that reloads the list', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockRejectedValueOnce(new ApiError(500, 'Something went wrong. Please try again.', null, null));
    listPeopleMock.mockResolvedValueOnce([{ id: 1, name: 'Ann' }]);
    renderSection();

    expect(await screen.findByText("Couldn't load people.")).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Ann')).toBeTruthy();
    expect(listPeopleMock).toHaveBeenCalledTimes(2);
  });

  it('F3.AC6 an empty list shows the empty state and moves focus to the name field', async () => {
    listPeopleMock.mockResolvedValue([]);
    renderSection();

    expect(await screen.findByText('No people yet. Add the people on this trip to start splitting costs.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    expect(nameField()).toBeTruthy();
    expect(document.activeElement).toBe(nameField());
  });

  it('F3.AC6 the People heading is shown with the name field and Add person button', async () => {
    listPeopleMock.mockResolvedValue([]);
    renderSection();

    expect(await screen.findByRole('heading', { name: 'People' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add person' })).toBeTruthy();
  });

  it('F3.AC2 a network error shows the generic message and keeps the typed name', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValue([]);
    addPersonMock.mockRejectedValue(new TypeError('network down'));
    renderSection();

    await user.type(await screen.findByLabelText('Name'), 'Sam{Enter}');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Something went wrong. Please try again.');
    expect(nameField().value).toBe('Sam');
    expect((screen.getByRole('button', { name: 'Add person' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

// onPeopleChanged tells the trip page when the people change, so the Expenses section can update (F4.R5, F4.R8).
describe('F4 People section notifies the trip page', () => {
  beforeEach(() => {
    listPeopleMock.mockReset();
    addPersonMock.mockReset();
    removePersonMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('F4.AC9 onPeopleChanged is called once after the first person is added', async () => {
    const user = userEvent.setup();
    const onPeopleChanged = vi.fn();
    listPeopleMock.mockResolvedValue([]);
    addPersonMock.mockResolvedValue({ ok: true, person: { id: 1, name: 'Sam' } });
    render(<PeopleSection tripId={TRIP_ID} onPeopleChanged={onPeopleChanged} />);

    await user.type(await screen.findByLabelText('Name'), 'Sam{Enter}');

    expect(await screen.findByText('Sam')).toBeTruthy();
    expect(onPeopleChanged).toHaveBeenCalledTimes(1);
  });

  it('F4.R5 onPeopleChanged is called once after a person is removed', async () => {
    const user = userEvent.setup();
    const onPeopleChanged = vi.fn();
    listPeopleMock.mockResolvedValue([
      { id: 1, name: 'Ann' },
      { id: 2, name: 'Sam' },
    ]);
    removePersonMock.mockResolvedValue('removed');
    render(<PeopleSection tripId={TRIP_ID} onPeopleChanged={onPeopleChanged} />);

    await user.click(await screen.findByRole('button', { name: 'Remove Sam' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Remove Sam?' })).getByRole('button', { name: 'Remove' }));

    expect((await screen.findByRole('status')).textContent).toBe('Sam removed from the trip.');
    expect(onPeopleChanged).toHaveBeenCalledTimes(1);
  });

  it('F4.R8 onPeopleChanged is not called when the add fails', async () => {
    const user = userEvent.setup();
    const onPeopleChanged = vi.fn();
    listPeopleMock.mockResolvedValue([{ id: 1, name: 'Sam' }]);
    addPersonMock.mockResolvedValue({
      ok: false,
      field: 'name',
      message: 'Someone with this name is already on this trip.',
    });
    render(<PeopleSection tripId={TRIP_ID} onPeopleChanged={onPeopleChanged} />);

    await user.type(await screen.findByLabelText('Name'), 'sam{Enter}');

    expect(await screen.findByText('Someone with this name is already on this trip.')).toBeTruthy();
    expect(onPeopleChanged).not.toHaveBeenCalled();
  });

  it('F4.R8 onPeopleChanged is not called on the first load', async () => {
    const onPeopleChanged = vi.fn();
    listPeopleMock.mockResolvedValue([{ id: 1, name: 'Ann' }]);
    render(<PeopleSection tripId={TRIP_ID} onPeopleChanged={onPeopleChanged} />);

    expect(await screen.findByText('Ann')).toBeTruthy();
    expect(onPeopleChanged).not.toHaveBeenCalled();
  });

  it('F4.R8 onPeopleChanged is called when the list reloads after its first load', async () => {
    const user = userEvent.setup();
    const onPeopleChanged = vi.fn();
    listPeopleMock
      .mockResolvedValueOnce([{ id: 2, name: 'Sam' }])
      .mockResolvedValueOnce([]);
    removePersonMock.mockResolvedValue('not-found');
    render(<PeopleSection tripId={TRIP_ID} onPeopleChanged={onPeopleChanged} />);

    await user.click(await screen.findByRole('button', { name: 'Remove Sam' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Remove Sam?' })).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(listPeopleMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onPeopleChanged).toHaveBeenCalledTimes(1));
  });
});
