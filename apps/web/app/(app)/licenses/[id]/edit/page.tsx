import { LicenseFormScreen } from '@/components/licenses/license-form-screen';

export default async function EditLicensePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LicenseFormScreen mode="edit" id={id} />;
}
