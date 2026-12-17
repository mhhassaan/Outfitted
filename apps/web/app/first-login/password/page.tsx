import { Suspense } from 'react';
import { FirstLogin } from './first-login';

export const metadata = { title: 'Change your password' };

export default function FirstLoginPage() {
  return (
    <Suspense>
      <FirstLogin />
    </Suspense>
  );
}
