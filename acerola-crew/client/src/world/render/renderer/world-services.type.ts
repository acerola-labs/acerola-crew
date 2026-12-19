import type { ArtModule } from '../../../art/api.type';
import type { WorldAssets } from '../../assets.util';
import type { Sim } from '../../sim/sim.module';

/** What every painter needs from the outside: the art, the simulation and the (optional) loaded assets. */
export interface WorldServices {
  readonly art: ArtModule;
  readonly sim: Sim;
  assets: WorldAssets | null;
}
