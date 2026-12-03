/** The set finder's host of the shopping list: the sets to get and what is still needed. */
import type { GameData } from '../../../data/gamedata.ts';
import { MenuFrame } from '../../components/Chrome.tsx';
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
  shop: ReturnType<typeof useShoppingList>; // the list and its recipes, put together once by whoever draws the parts
}

/**
 * The shopping list: the sets to get with their pieces, and what is still needed (on desktop with
 * the auction house search lines). Desktop shows the two parts side by side, a phone one under
 * the other.
 */
export function Shopping({ gd, skin, phone, width, part, shop }: ShoppingProps) {
  const { list, recipes, data } = shop;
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

/** The props of PhoneShopping. */
interface PhoneShoppingProps {
  gd: GameData; // the game data
  skin: Skin; // the skin of the set bars
  width: number; // the room the sets' bars have (stage px)
}

/** The phone's List tab: the whole shopping list, one part under the other. */
export function PhoneShopping({ gd, skin, width }: PhoneShoppingProps) {
  const shop = useShoppingList(gd);
  return <Shopping gd={gd} skin={skin} phone width={width} part="both" shop={shop} />;
}

/** The props of DesktopShopping. */
interface DesktopShoppingProps {
  gd: GameData; // the game data
  skin: Skin; // the skin of the frames and set bars
  sets: { x: number; w: number }; // the sets' frame, across (stage px)
  needs: { x: number; w: number }; // the frame of what is still needed, across (stage px)
  y: number; // the frames' top (stage px)
  h: number; // the frames' height (stage px)
}

/** The desktop's shopping list: the sets on the left, what is still needed on the right, from one list. */
export function DesktopShopping({ gd, skin, sets, needs, y, h }: DesktopShoppingProps) {
  const shop = useShoppingList(gd);
  return (
    <>
      <MenuFrame x={sets.x} y={y} w={sets.w} h={h} skin={skin} />
      <div className="abs scroll-y" style={{ left: sets.x + 14, top: y + 12, width: sets.w - 28, height: h - 24 }}>
        <Shopping gd={gd} skin={skin} phone={false} width={sets.w - 44} part="sets" shop={shop} />
      </div>
      <MenuFrame x={needs.x} y={y} w={needs.w} h={h} skin={skin} />
      <div className="abs scroll-y" style={{ left: needs.x + 18, top: y + 14, width: needs.w - 36, height: h - 28 }}>
        <Shopping gd={gd} skin={skin} phone={false} width={needs.w - 36} part="needs" shop={shop} />
      </div>
    </>
  );
}
