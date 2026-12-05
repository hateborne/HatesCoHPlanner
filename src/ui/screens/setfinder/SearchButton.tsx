/** The set finder's Search and Reset buttons, and the Search label that says how far a running search is. */
import { queryProblem } from '../../../engine/finder/query.ts';
import { useFinder } from '../../../state/finder.ts';
import { usePriorityColors } from '../../../state/findercolors.ts';

/** The props of SearchLabel. */
interface SearchLabelProps {
  idle: string; // the text shown while no search is running
}

/** "Search", or how far the running search is. It alone redraws as the search moves on. */
export function SearchLabel({ idle }: SearchLabelProps) {
  const progress = useFinder((s) => s.progress);
  return <>{progress === null ? idle : `Searching ${Math.round(progress * 100)}%`}</>;
}

/** The props of SearchButton. */
interface SearchButtonProps {
  width: number | string; // the button's CSS width
  onSearch: () => void; // starts the search when the button is clicked
}

/** The Search button: off while a search runs, the form is incomplete or the finder can't work here. */
export function SearchButton({ width, onSearch }: SearchButtonProps) {
  const ready = useFinder((s) => !!s.buildStatistics && !s.problem && !queryProblem(s.query) && s.progress === null);
  return (
    <button
      data-testid="finder:search"
      className="info-button"
      style={{ position: 'static', width }}
      disabled={!ready}
      onClick={onSearch}
    >
      <SearchLabel idle="Search" />
    </button>
  );
}

/** The props of ResetButton. */
interface ResetButtonProps {
  width: number | string; // the button's CSS width
}

/** The Reset button: empties the search form and puts the priorities' colours and glow back as they came. */
export function ResetButton({ width }: ResetButtonProps) {
  // empties the form and puts the colours back
  const reset = () => {
    useFinder.getState().resetQuery();
    usePriorityColors.getState().reset();
  };
  return (
    <button
      data-testid="finder:reset"
      className="info-button"
      title="Clear the search and put the priorities' colours back"
      style={{ position: 'static', width }}
      onClick={reset}
    >
      Reset
    </button>
  );
}
