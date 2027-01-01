import { RequireAccess } from '@/components/domain/require-access';
import { StockLevelsScreen } from '@/components/stock/levels-screen';

export default function Page() {
  return (
    <RequireAccess perm="stock.read" title="Stock">
      <StockLevelsScreen />
    </RequireAccess>
  );
}
