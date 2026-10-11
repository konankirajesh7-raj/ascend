import WhatsAppDashboard from '@/components/whatsapp/WhatsAppDashboard';
import WhatsAppAssistantSettings from '@/components/whatsapp/WhatsAppAssistantSettings';
import WhatsAppFaqs from '@/components/whatsapp/WhatsAppFaqs';

export default function WhatsAppPage() {
  return (
    <div className="space-y-8">
      <WhatsAppDashboard />
      <WhatsAppAssistantSettings />
      <WhatsAppFaqs />
    </div>
  );
}
