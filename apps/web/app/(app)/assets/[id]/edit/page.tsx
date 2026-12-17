import { AssetFormScreen } from '@/components/assets/asset-form-screen';

export default async function EditAssetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AssetFormScreen mode="edit" id={id} />;
}
