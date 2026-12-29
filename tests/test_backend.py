"""Offline tests: no provider calls, no real credentials, no Hermes config changes."""
import importlib.util
import pathlib
import unittest
from unittest.mock import patch


ENTRY = pathlib.Path(__file__).resolve().parents[1] / 'dashboard' / 'plugin_api.py'
spec = importlib.util.spec_from_file_location('credits_bar_test_api', ENTRY)
api = importlib.util.module_from_spec(spec)
spec.loader.exec_module(api)


class CreditsBarTests(unittest.TestCase):
    def test_key_and_destination_are_fixed(self):
        for adapter, host, key in (
            ('kie', 'api.kie.ai', 'KIE_API_KEY'),
            ('lovable', 'api.lovable.dev', 'LOVABLE_API_KEY'),
            ('openrouter', 'openrouter.ai', 'OPENROUTER_API_KEY'),
            ('deepseek', 'api.deepseek.com', 'DEEPSEEK_API_KEY'),
        ):
            raw = {'id': adapter, 'adapter': adapter, 'workspaceId': 'ws_demo',
                   'apiKeyEnv': 'UNRELATED_SECRET',
                   'options': {'url': 'https://example.invalid/', 'headerName': 'X-Test'}}
            with patch.object(api, '_read_provider_secret', return_value='fake-test-value') as read:
                request, error = api._build_request(raw)
                self.assertEqual(error, '')
                self.assertEqual(request.host, host)
                read.assert_called_once_with(key)

    def test_missing_key_never_creates_request(self):
        with patch.object(api, '_read_provider_secret', return_value=None):
            request, error = api._build_request({'adapter': 'kie'})
            self.assertIsNone(request)
            self.assertIn('KIE_API_KEY', error)

    def test_invalid_workspace_never_fetches_a_credential(self):
        with patch.object(api, '_read_provider_secret') as read:
            request, error = api._build_request({'adapter': 'lovable', 'workspaceId': '../xyz'})
            self.assertIsNone(request)
            self.assertTrue(error)
            read.assert_not_called()

    def test_legacy_custom_platform_migrates_to_link_only(self):
        normalized = api._normalize_platform({'id':'example','adapter':'usage_json',
            'apiKeyEnv':'OTHER_SECRET','topUpUrl':'https://example.com',
            'options': {'url':'https://example.invalid/'}})
        self.assertEqual(normalized['adapter'], 'none')
        self.assertEqual(normalized['apiKeyEnv'], '')
        self.assertEqual(normalized['options'], {})
        self.assertEqual(normalized['topUpUrl'], 'https://example.com')

    def test_icon_only_setting_survives_save(self):
        self.assertEqual(api._normalize_platform({'id':'claude','adapter':'none',
                        'settings':{'display':'icon'}})['settings']['display'],'icon')

    def test_response_normalization(self):
        self.assertEqual(api._normalize({'adapter':'kie'}, {'data': 12.5}), (12.5,'credits',''))
        self.assertEqual(api._normalize({'adapter':'lovable'}, {'available_credits':'10.5'}), (10.5,'credits',''))
        self.assertEqual(api._normalize({'adapter':'openrouter'}, {'data':{'total_credits':25,'total_usage':4}}), (21,'usd',''))

    def test_no_credential_write_route(self):
        self.assertFalse(any(route.path == '/credential' for route in api.router.routes))

    def test_status_never_returns_key_material(self):
        with patch.object(api, '_read_provider_secret', return_value='fake-test-value'):
            status = api.credential_status()
            self.assertNotIn('fake-test-value', str(status))
            self.assertTrue(all(row == {'present':True} for row in status['vars'].values()))

    def test_donation_is_opt_in(self):
        self.assertFalse(api._defaults()['donation']['enabled'])


if __name__ == '__main__':
    unittest.main()
