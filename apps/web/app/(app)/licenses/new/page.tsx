import { LicenseFormScreen } from '@/components/licenses/license-form-screen';

export const metadata = { title: 'New license' };

export default function NewLicensePage() {
  return <LicenseFormScreen mode="create" />;
}
