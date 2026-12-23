'use client';

import { useEffect } from 'react';
import { configureAdminApiClient } from '@/lib/admin-api-client';
import { CompanyWorkspaceProvider } from '@/contexts/CompanyWorkspaceContext';
import LanguageProvider from '@/components/i18n/LanguageProvider';

/** Configure axios — runs on login, /admin, and /{companySlug} workspaces. */
export default function RootClientProviders({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    configureAdminApiClient();
  }, []);

  return (
    <LanguageProvider>
      <CompanyWorkspaceProvider>{children}</CompanyWorkspaceProvider>
    </LanguageProvider>
  );
}
