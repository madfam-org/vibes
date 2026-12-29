"""Small, synthetic calibration checks for the optional listening audit."""

import unittest
from importlib.util import find_spec


@unittest.skipUnless(find_spec("numpy"), "Install NumPy for the optional calibration audit.")
class MeasurementTests(unittest.TestCase):
    def test_reference_mean_is_separate_from_the_original_score(self):
        import numpy as np

        from audit_native import compare, mean_ratio, mean_sensitivity

        x = np.tile([[.25, .25], [-.25, -.25]], (4096, 1))
        y = x + [.125, -.125]
        self.assertEqual(mean_ratio(x), 0)
        self.assertAlmostEqual(mean_ratio(y), 1/np.sqrt(5))
        self.assertGreater(compare(y, x)["spectral_error"], .3)
        self.assertAlmostEqual(mean_sensitivity(y, x[:, :1]), 0)
        self.assertAlmostEqual(mean_sensitivity(y, x), 0)
        self.assertAlmostEqual(mean_ratio(y), 1/np.sqrt(5))
        with self.assertRaisesRegex(ValueError, "constant"):
            mean_sensitivity(np.ones_like(x), x)

    def test_energy_distribution_measures_delay_in_milliseconds(self):
        import numpy as np

        from audit_native import timing

        x = np.zeros((2000, 2))
        x[40] = [.25, -.1]
        x[180] = [0, .42]
        shifted = np.roll(x * .5, 441, axis=0)
        for ms in timing(x, shifted).values():
            self.assertAlmostEqual(ms, 10)
        for ms in timing(x, x[:, ::-1]).values():
            self.assertAlmostEqual(ms, 0)

    def test_high_band_power_and_silence_floor(self):
        import numpy as np

        from audit_native import high_band

        bins = np.zeros((4, 2, 2049))
        bins[:, :, 100] = 1
        self.assertEqual(high_band(bins, 4096), -80)
        bins[2:, :, 1000] = np.sqrt(2)
        self.assertAlmostEqual(high_band(bins, 4096), 10*np.log10(.5))
        bins[2:, :, 2000] = np.sqrt(2)
        self.assertAlmostEqual(high_band(bins, 4096), 10*np.log10(1/3))

    def test_diagnostics_leave_primary_measures_unchanged(self):
        import numpy as np

        from audit_native import compare

        rng = np.random.default_rng(44)
        x = rng.normal(0, .04, (8192, 2))
        detail = compare(x, .25*x, diagnostics=True)
        ordinary = compare(x, .25*x)
        self.assertEqual(ordinary, {key: detail[key] for key in ordinary})
        self.assertEqual(detail["high_band_delta_db"], 0)
        self.assertAlmostEqual(detail["waveform_similarity"], 1)
        self.assertEqual(detail["energy_distance_ms"], 0)
        self.assertEqual(detail["first_tenth_error_ms"], 0)
