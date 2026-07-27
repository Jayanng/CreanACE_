import { APassBadge } from '@/components/ui/apass-badge';
import { ATokenBadge } from '@/components/ui/atoken-badge';
import { EligibilityPill } from '@/components/ui/eligibility-pill';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function KitchenSinkPage() {
  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-bold">Kitchen sink</h1>
      <Card>
        <CardHeader>
          <CardTitle>A-Pass badges</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <APassBadge state="unverified" />
          <APassBadge state="verifying" />
          <APassBadge tier={50} subTier={1} subGroup="AB" status={1} />
          <APassBadge state="frozen" status={2} />
          <APassBadge state="expired" expirationTime={1} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>A-Token badges</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <ATokenBadge applyStatus="PENDING" flowType="LAUNCH" />
          <ATokenBadge applyStatus="ISSUED" flowType="LAUNCH_WRAPPED" countries={['US']} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Eligibility pill (needs API)</CardTitle>
        </CardHeader>
        <CardContent>
          <EligibilityPill
            chain="base"
            atoken="0xATOKREALESTATE010000000000000000000001"
            address="0xACCR000000000000000000000000000000000001"
          />
        </CardContent>
      </Card>
    </div>
  );
}
