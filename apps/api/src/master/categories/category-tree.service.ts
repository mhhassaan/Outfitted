import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/** Parent chains of the category tree, read from the (small) categories table. */
@Injectable()
export class CategoryTreeService {
  constructor(private readonly prisma: PrismaService) {}

  private async parentMap(): Promise<Map<string, string | null>> {
    const rows = await this.prisma.client.category.findMany({ select: { id: true, parentId: true } });
    return new Map(rows.map((r) => [r.id, r.parentId]));
  }

  /** The category itself first, then its parents up to the root. Empty when the id is unknown. */
  async ancestors(categoryId: string): Promise<string[]> {
    const parents = await this.parentMap();
    const out: string[] = [];
    let id: string | null | undefined = categoryId;
    while (id && parents.has(id) && !out.includes(id)) {
      out.push(id);
      id = parents.get(id);
    }
    return out;
  }

  /** The category itself and every descendant, archived ones included. */
  async subtree(categoryId: string): Promise<string[]> {
    const parents = await this.parentMap();
    const out = [categoryId];
    for (let i = 0; i < out.length; i++) for (const [id, p] of parents) if (p === out[i] && !out.includes(id)) out.push(id);
    return out;
  }
}
