/** The set finder's note of what went wrong with the last step. */
import { useFinder } from '../../../state/finder.ts';
import { BAD } from '../../skin/palette.ts';

/** Something that went wrong with the last step, in red (nothing when all is well). */
export function Note() {
  const note = useFinder((s) => s.note);
  return note ? (
    <div
      className="body-text"
      data-testid="finder:note"
      role="status"
      style={{ color: BAD, fontSize: 16, marginBottom: 8 }}
    >
      {note}
    </div>
  ) : null;
}
