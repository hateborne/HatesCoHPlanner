/** The set finder's host of the shopping list: the sets to get and what is still needed. */
import type { GameData } from '../../../data/gamedata.ts';
import type { Skin } from '../../skin/skin.ts';
import { ShopNeeds, ShopSets, useShoppingList } from '../FinderShopping.tsx';
import { Note } from './Note.tsx';

/** The props of Shopping. */
interface ShoppingProps {
  gd: GameData; // the game data
  skin: Skin; // the skin of the set bars
  phone: boolean; // the phone layout
  width: number; // the room the sets' bars have (stage px)
  part: 'sets' | 'needs' | 'both'; // which part to draw: the sets, what is needed, or both
}

/**
 * The shopping list: the sets to get with their pieces, and what is still needed (on desktop with
 * the auction house search lines). Desktop shows the two parts side by side, a phone one under
 * the other.
 */
export function Shopping({ gd, skin, phone, width, part }: ShoppingProps) {
  const { list, recipes, data } = useShoppingList(gd);
  return (
    <>
      {part === 'needs' ? null : <Note />}
      {part === 'needs' ? null : (
        <ShopSets gd={gd} skin={skin} list={list} phone={phone} width={width} recipes={data} />
      )}
      {part === 'both' && list.sets.length ? <div style={{ height: 12 }} /> : null}
      {part === 'sets' ? null : <ShopNeeds gd={gd} list={list} phone={phone} recipes={recipes} />}
    </>
  );
}
