import type { Http } from '../http';
import { type Favorite, FavoriteListSchema } from '../schemas';

/** /favorites: a signed-in customer's favourite products. */
export class FavoritesApi {
  constructor(private readonly http: Http) {}

  list(token: string): Promise<Favorite[]> {
    return this.http.get('/favorites', FavoriteListSchema, token);
  }
}
