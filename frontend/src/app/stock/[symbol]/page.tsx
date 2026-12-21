import StockDetailWorkspace from '../../../components/StockDetailWorkspace';

export const dynamic = 'force-dynamic';

export default async function StockDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ symbol: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const { symbol } = await params;
  const { from } = await searchParams;
  return <StockDetailWorkspace symbol={decodeURIComponent(symbol)} fromTab={from} />;
}
