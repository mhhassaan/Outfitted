import { AssetFormScreen } from '@/components/assets/asset-form-screen';

export const metadata = { title: 'New asset' };

export default function NewAssetPage() {
  return <AssetFormScreen mode="create" />;
}
